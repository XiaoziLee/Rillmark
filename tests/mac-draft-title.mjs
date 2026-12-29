import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const start=async()=>{
    await p.evaluate(()=>{loadFile({name:'标题.md',text:''});draw(0)});
    for(let n=0;n<3;n++)await k.press('Shift+Digit3');
    await k.press('Space');
    assert.equal(await q('.mac-heading-draft .inline-mark').textContent(),'### ');
  };
  const raw=()=>p.evaluate(()=>serialized());
  await start();await k.press('Backspace');await k.insertText('甲');
  assert.equal(await raw(),'###甲');
  assert.equal(await q('.mac-structured').count(),0);
  await start();await k.insertText('日出');await k.press('Meta+ArrowLeft');
  assert.equal(await f.evaluate(el=>el.selectionStart),0);
  await k.insertText('甲');assert.equal(await raw(),'甲### 日出');
  await start();await k.insertText('日出');await k.press('ArrowLeft');await k.press('ArrowLeft');
  await k.press('Backspace');await k.insertText('乙');assert.equal(await raw(),'###乙日出');

  await start();await k.insertText('日出');
  const draft=q('.mac-heading-draft');
  const size=await draft.evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
  assert.ok(await draft.evaluate(el=>getComputedStyle(el).color!==getComputedStyle(el.firstElementChild).color));
  await k.press('Enter');
  assert.equal(await q('#paper h3').textContent(),'日出');
  assert.ok(await q('#paper h3').evaluate((el,n)=>parseFloat(getComputedStyle(el).fontSize)>n,size));
  await k.press('ArrowUp');await k.press('Meta+ArrowLeft');
  assert.equal(await f.evaluate(el=>el.selectionStart),4);
  assert.equal(await draft.count(),0);
  await k.insertText('甲');assert.equal(await raw(),'### 甲日出\n\n');
  await k.press('Meta+ArrowLeft');await k.press('Backspace');await k.insertText('乙');
  assert.equal(await raw(),'乙甲日出\n\n');
  await k.press('Meta+z');await k.press('Meta+z');assert.equal(await raw(),'### 甲日出\n\n');
});
console.log('Mac new and confirmed headings retain distinct visible prefixes, sizes and deletion boundaries');
