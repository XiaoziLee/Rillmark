import {chromium,firefox,webkit} from 'playwright';
const name=process.env.RILLMARK_ENGINE||'chromium';
if(!['chromium','firefox','webkit'].includes(name))throw Error('Unsupported test engine '+name);
export const browserType={chromium,firefox,webkit}[name];
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
// Optional for serial suites. Each test still owns a fresh browser context,
// including downloads, additional pages, permissions and local storage.
let group=null;
export async function withBrowserGroup(fn){
  if(group)throw Error('Nested browser groups are not supported');
  const current=group={};
  try{return await fn()}
  finally{
    group=null;
    await current.browser?.close();
  }
}
export async function test(fn, viewport={width:1040,height:800}){
  if(group&&!group.browser?.isConnected())group.browser=await browserType.launch();
  const browser=group?.browser??await browserType.launch();
  const owned=group===null;
  try{
    return await exercise(browser,fn,viewport);
  }finally{
    // Suites can create extra independent pages via context().browser().
    if(owned)await browser.close();
    else await Promise.all(browser.contexts().map(context=>context.close()));
  }
}
async function exercise(browser,fn,{deviceScaleFactor,...viewport}){
  const page=await browser.newPage({viewport,deviceScaleFactor});
  const errors=[];
  page.on('pageerror',e=>{console.error(e);errors.push(e.message)});
  page.setDefaultTimeout(4000);
  // Engine startup and file navigation contend with VM tests. Keep the
  // four-second interaction limit independent from this first navigation.
  const start=process.env.RILLMARK_PREVIEW==='1'?'target/preview/index.html':'dist/index.html';
  await page.goto(pathToFileURL(start).href,{timeout:20000});
  await page.waitForSelector('body[data-ready]');
  await fn(page, page.keyboard, page.locator('textarea'),sel=>page.locator(sel));
  assert.deepEqual(errors,[]);
}
