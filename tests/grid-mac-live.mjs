import {smartTab} from './helpers/smart-tab.mjs';
import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(smartTab);
  await p.addInitScript(()=>{window.ipc={postMessage(){}};window.__rillMac=true});
  await p.reload();await q('body[data-ready]').waitFor();
  const grid='| 原始 | 结果 |\n| --- | ---: |\n| 128 | **重点** |\n| $x^2$ | 255 |';
  await p.evaluate(text=>{
    state.inline=true;rillNative({type:'opened',text,name:'灰度.md',documentId:3});
  },grid);
  await q('td').first().click();
  const focus=q('.grid-scroll input:focus');
  const click=async selector=>{
    const [x,y]=await q(selector).evaluate(el=>{
      const range=new Range();
      range.setStart(el.firstChild,1);range.setEnd(el.firstChild,2);
      const b=range.getBoundingClientRect();
      return [b.left+1,b.top+b.height/2];
    });
    await p.mouse.click(x,y);
  };
  await click('.mac-grid-face strong');
  assert.deepEqual(await focus.evaluate(el=>[el.value,el.selectionStart]),['**重点**',3]);
  await k.insertText('新');await k.press('Tab');
  assert.deepEqual(await focus.evaluate(el=>[el.value,el.selectionStart]),['**重新点**',7]);
  await k.press('Tab');
  assert.equal(await q('.mac-grid-face strong').textContent(),'重新点');
  await k.press('Tab');await k.press('Tab');
  assert.equal(await q('tbody tr').count(),3);
  assert.equal(await q('.mac-grid-face strong').textContent(),'重新点');
  assert.ok(await q('.mac-grid-face msup').isVisible());
  const math=await q('.mac-grid-face msup').boundingBox();
  await p.mouse.click(math.x+math.width/2,math.y+math.height/2);
  assert.deepEqual(await focus.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd]),['$x^2$',1,4]);
  await k.press('ArrowRight');assert.deepEqual(await focus.evaluate(el=>[el.value,el.selectionStart]),['$x^2$',4]);
  await k.insertText('+1');await k.press('Tab');
  assert.deepEqual(await focus.evaluate(el=>[el.value,el.selectionStart]),['$x^2+1$',7]);
  await k.press('Tab');
  assert.equal(await q('.mac-grid-face math').textContent(),'x2+1');
  await focus.fill('<img src=x onerror=alert(1)>');
  await k.press('Tab');
  assert.equal(await q('.mac-grid-face img').count(),0);
  assert.equal(await q('tbody tr').nth(1).locator('.mac-grid-face').last().textContent(),'<img src=x onerror=alert(1)>');
  const before=await p.evaluate(()=>serialized());
  assert.ok(before.includes('**重新点**')&&before.includes('$x^2+1$'));
  await k.press('Escape');
  assert.equal(await p.evaluate(()=>serialized()),before);
});
console.log('Mac formatted cells retain typesetting and click locations through Tab, changes and row creation');
