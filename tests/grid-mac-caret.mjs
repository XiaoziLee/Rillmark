import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.ipc={postMessage(){}};window.__rillMac=true});
  await p.reload();await q('body[data-ready]').waitFor();
  const source='\ufeff上文\r\n\r\n| 原始 | 结果 |\r\n| :--- | ---: |\r\n'+
    '| 128 | 128 |\r\n| 甲\\|乙 | **重点** 和 *重点* |\r\n| 👩🏽‍💻试验 | $x^2$ |\r\n\r\n下文';
  await p.evaluate(text=>{state.inline=true;rillNative({type:'opened',text,name:'灰度.md',documentId:3})},source);
  const focus=q('.grid-scroll input:focus');
  const read=()=>p.evaluate(()=>serialized());
  const click=async(r,c,n,expected,selector)=>{
    let target=q('tr').nth(r).locator('td,th').nth(c);
    if(selector)target=target.locator(selector);
    await target.scrollIntoViewIfNeeded();
    const [x,y]=await target.evaluate((el,n)=>{
      const range=new Range();
      range.setStart(el.firstChild,n);range.setEnd(el.firstChild,n+1);
      const b=range.getBoundingClientRect();
      return [b.left+1,b.top+b.height/2];
    },n);
    await p.mouse.click(x,y);
    assert.deepEqual(await focus.evaluate(el=>[+el.dataset.row,+el.dataset.col,el.selectionStart,el.selectionEnd]),[r,c,expected,expected]);
    assert.equal(await read(),source);
  };
  await click(1,0,2,2);
  await k.insertText('0');
  assert.equal(await read(),source.replace('| 128 | 128 |','| 1208 | 128 |'));
  await k.press('Meta+z');await k.press('Escape');
  assert.equal(await read(),source);
  await click(1,1,1,1);await k.press('Escape');
  await click(0,1,1,1);await k.press('Escape');
  await click(2,0,2,2);await k.press('Escape');
  await click(2,1,1,3,'strong');await k.press('Escape');
  await click(2,1,1,'**重点** 和 *重'.length,'em');await k.press('Escape');
  await click(3,0,'👩🏽‍💻'.length,'👩🏽‍💻'.length);await k.press('Escape');
  await q('td msup').click();
  assert.deepEqual(await focus.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd]),['$x^2$',1,4]);
  await k.press('ArrowRight');assert.deepEqual(await focus.evaluate(el=>[el.value,el.selectionStart]),['$x^2$',4]);
  await k.press('Escape');assert.equal(await read(),source);
  await p.evaluate(()=>paper.style.setProperty('--document-scale','1.3'));
  await click(1,1,2,2);
  await k.press('Tab');assert.equal(await focus.inputValue(),'甲|乙');
  await k.press('Shift+Tab');assert.equal(await focus.inputValue(),'128');
  await q('p').last().click();
  assert.equal(await q('.grid-bar').count(),0);
  assert.equal(await read(),source);
});
console.log('Mac table clicks preserve exact cell and visible character, repeated text, escaped pipes, styling, math and zoom');
