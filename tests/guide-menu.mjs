import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>window.ipc={postMessage:()=>{}});
  await p.reload();await q('body[data-ready]').waitFor();
  const menu=topic=>p.evaluate(topic=>rillNative({type:'menu',command:'help-'+topic}),topic);
  await f.fill('本机帮助测试');
  await menu('other');assert.equal(await q('#guide').count(),0);
  for(const topic of ['formula','start','about','markdown','picture','table','large','privacy','export']){
    await menu(topic);await q('#guide[open]').waitFor();
    assert.equal(await q('#guide [aria-pressed=true]').getAttribute('data-page'),topic);
    await menu('other');
    await k.press('Escape');await q('#guide').waitFor({state:'detached'});
  }
  await p.evaluate(()=>rillNative({type:'menu',command:'preferences'}));
  await menu('formula');assert.equal(await q('#guide').count(),0);
  await k.press('Escape');assert.equal(await f.inputValue(),'本机帮助测试');
});
console.log('Native help topics select a single local page, preserving modal and editor state');
