import {test} from '../browser.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  await p.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  const text=readFileSync('docs/水位记录.md','utf8');
  await p.evaluate(async text=>{loadFile({name:'水位记录.md',text});await document.fonts.ready},text);
  assert.equal(await q('math[display=block]').count(),3);
  assert.equal(await q('math[display=block] .rm-series').count(),3);
  const shot=async kind=>{
    await p.evaluate(async()=>{await document.fonts.ready;await new Promise(requestAnimationFrame)});
    await p.screenshot({path:'test-results/water-'+kind+'.png',animations:'disabled'});
    return p.evaluate(()=>Array.from(paper.querySelectorAll('h3,math[display=block],li input[type=checkbox]'),el=>{
      const {x,y,width,height}=el.getBoundingClientRect();
      return [x,y,width,height];
    }));
  };
  const before=await shot('read');assert.equal(before.length,8);
  await q('li>p').filter({hasText:'原始数据'}).click();
  await k.press('Meta+ArrowRight');await k.insertText('🌱');
  assert.equal(await p.evaluate(()=>serialized()),text.replace('保存。','保存。🌱'));
  const after=await shot('edit');assert.equal(after.length,before.length);
  const drift=Math.max(...after.flat().map((v,i)=>Math.abs(v-before.flat()[i])));
  assert.ok(drift<.75,JSON.stringify({before,after}));
  await k.press('Meta+z');await k.press('Escape');
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  console.log(JSON.stringify({before,after,drift}));
},{width:820,height:820});
