import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {mathSeek} from './helpers/mac-math-seek.mjs';

for(const inFormula of [false,true])await test(async(p,k,f,q)=>{
  const line='> Reading $\\sq{y}$ and $\\sq{z}$ after.';
  const at=inFormula?line.indexOf('y'):line.indexOf('Reading');
  await mathSeek(p,q,line+'\n\n',at);
  const end=at+(inFormula?1:7);
  await f.evaluate((el,[a,b])=>el.setSelectionRange(a,b,'backward'),[at,end]);
  const position=()=>p.evaluate(async()=>{
    await document.fonts.ready;
    for(let i=0;i<3;i++)await new Promise(requestAnimationFrame);
    const el=active.field;
    return [el.getBoundingClientRect().top,el===initialField,el===document.activeElement,
      el.value,el.selectionStart,el.selectionEnd,el.selectionDirection,dirty,pageEdits.size];
  });
  const before=await position();
  const sheet=q('.inline-sheet');
  assert.equal(await sheet.locator('msup').count(),0);
  await p.evaluate(()=>releaseMath());
  await p.waitForFunction(()=>mathIndex(flow.store).next>0);
  const after=await position();
  assert.equal(await sheet.locator('msup').count(),inFormula?1:2);
  assert.equal(await sheet.locator('msup').last().textContent(),'z2');
  if(inFormula)assert.equal(await q('.inline-preview msup').textContent(),'y2');
  assert.deepEqual(before.slice(1),[true,true,line,at,end,'backward',false,0]);
  assert.deepEqual(after.slice(1),before.slice(1));
  assert.ok(Math.abs(after[0]-before[0])<=1,JSON.stringify({before,after}));
  await sheet.locator('msup').last().click();
  assert.deepEqual(await f.evaluate(el=>[el.selectionStart,el.value.slice(el.selectionStart,el.selectionEnd)]),
    [line.lastIndexOf('\\sq'),'\\sq{z}']);
  await k.insertText('w^3');
  assert.equal(await f.inputValue(),line.replace('\\sq{z}','w^3'));
  await k.press('Meta+z');
  await p.waitForFunction(()=>!dirty&&pageEdits.size===0);
  assert.equal(await f.inputValue(),line);
  assert.equal(await q('.inline-preview msup').textContent(),'z2');
});
console.log('A delayed Mac TeX definition updates neighbors in the edited quote without losing the selection or history');
