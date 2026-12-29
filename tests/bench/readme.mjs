// Capture the real offline editor. Only the space outside its frame is styled here.
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {browserType} from '../browser.mjs';

const name='风筝有多高.md';
const text=readFileSync('docs/'+name,'utf8').split('\n\n>')[0];
const source='h=\\sqrt{25^2-15^2}=20';
assert.ok(text.includes(source));
mkdirSync('test-results',{recursive:true});
const file='test-results/readme-frame.html';
writeFileSync(file,`<!doctype html><meta charset="utf-8">
<style>
  body {margin:0;display:grid;place-items:center;height:100vh;
    background:linear-gradient(120deg,#d6e9e4,#e2efef 55%,#d1dfea)}
  iframe {width:832px;height:390px;border:0;border-radius:13px;
    box-shadow:0 15px 30px -11px #203d4b36,0 2px 7px #12414112,0 0 0 1px #14262a0c}
  @media (max-width:560px) {
    iframe {width:330px;height:428px}
  }
  @media (prefers-color-scheme:dark) {
    body {background:linear-gradient(120deg,#213b38,#243036 55%,#202835)}
    iframe {box-shadow:0 16px 34px -11px #0008,0 0 0 1px #f1ffff1f}
  }
</style>
<iframe title="Rillmark" src="../dist/index.html"></iframe>`);
const browser=await browserType.launch();
try{
  for(const narrow of [false,true])for(const colorScheme of ['light','dark']){
    const variant=colorScheme+(narrow?'-narrow':'');
    const viewport=narrow?{width:366,height:472}:{width:932,height:472};
    const page=await browser.newPage({viewport,deviceScaleFactor:2,
      colorScheme,reducedMotion:'reduce'});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
    await page.goto(pathToFileURL(file).href);
    const frame=page.frames().find(f=>f.url().endsWith('/dist/index.html'));
    assert.ok(frame);
    await frame.waitForSelector('body[data-ready]',{timeout:10000});
    await frame.evaluate(({name,text})=>rillNative({type:'opened',documentId:1,name,text}),{name,text});
    await frame.evaluate(()=>document.fonts.ready.then(()=>true));
    await frame.locator('#paper p msqrt').click();
    await frame.locator('.mac-tex-float msqrt').waitFor({timeout:5000});
    await page.mouse.move(1,1);
    await frame.waitForFunction(()=>document.querySelector('#count')?.textContent.startsWith('选中 '),
      null,{timeout:5000});
    const state=await frame.evaluate(()=>{
      const f=document.querySelector('textarea');
      const rect=document.querySelector('.mac-tex-float').getBoundingClientRect();
      return [serialized(),dirty,f.value.slice(f.selectionStart,f.selectionEnd),
        scrollPane.scrollWidth===scrollPane.clientWidth,
        rect.top>0&&rect.bottom<innerHeight-28&&rect.left>0&&rect.right<innerWidth];
    });
    assert.deepEqual(state,[text,false,source,true,true]);
    assert.deepEqual(errors,[]);
    await page.screenshot({path:'test-results/readme-'+variant+'.png',animations:'disabled'});
    console.log(variant,'selected the source without editing the sample');
    await page.close();
  }
}finally{await browser.close()}
