import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {mathSeek} from './helpers/mac-math-seek.mjs';

for(const inline of [false,true])await test(async(p,k,f,q)=>{
  const text=inline?'Value $\\sq{z}$ now.':'$$\\sq{z}\\label{last}$$';
  const at=text.indexOf('z');
  const preview=inline?'.inline-preview':'.equation-preview';
  await mathSeek(p,q,text+'\n\n',at);
  const mark=()=>f.evaluate((el,at)=>el.setSelectionRange(at,at+1,'backward'),at);
  const check=async()=>assert.deepEqual(await p.evaluate(()=>{
    const f=active.field;
    return [f===initialField,f===document.activeElement,f.value,f.selectionStart,f.selectionEnd,
      f.selectionDirection,dirty,pageEdits.size];
  }),[true,true,text,at,at+1,'backward',false,0]);
  await mark();
  await q(preview+' [aria-busy=true]').waitFor();
  assert.equal(await q('.tex-issue').count(),0);
  await check();
  if(!inline){
    await p.evaluate(()=>{const fail=releaseMath;window.releaseMath=null;fail(true)});
    await q('.tex-retry').waitFor();await check();
    await q('.tex-retry').click();
    await p.waitForFunction(()=>!!window.releaseMath);
    await q(preview+' [aria-busy=true]').waitFor();await check();
  }
  await p.evaluate(()=>releaseMath());
  await q(preview+' msup').waitFor();await check();
  assert.equal(await q(preview+' [aria-busy=true]').count(),0);
});
await test(async(p,k,f,q)=>{
  await mathSeek(p,q,'$$\\nosuchname{z}$$\n\n',4);
  await q('.equation-preview [aria-busy=true]').waitFor();
  await p.evaluate(()=>releaseMath());
  await q('.tex-issue').waitFor();
  assert.match(await q('.tex-issue').textContent(),/未识别的命令/);
  await q('.tex-issue').click();
  assert.match(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),/nosuchname/);
});
await test(async(p,k,f,q)=>{
  await mathSeek(p,q,'$$\\frac{z}{y$$\n\n',5);
  assert.match(await q('.tex-issue').textContent(),/闭合/);
  assert.equal(await q('[aria-busy=true].tex-wait').count(),0);
});
console.log('Mac formula previews wait for earlier commands, keep real syntax errors and retry without moving the selection');
