import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const panel=q('#new-table');
  const pick=(h,w)=>panel.locator('[data-h="'+h+'"][data-w="'+w+'"]');
  const dimensions=async(h,w)=>{
    const state=await panel.evaluate(d=>[
      +d.querySelector('[name=height]').value,+d.querySelector('[name=width]').value,
      d.querySelector('output').textContent,d.querySelectorAll('.included').length
    ]);
    assert.deepEqual(state,[h,w,h+' 行 × '+w+' 列',h*w]);
  };
  await f.focus();await k.press('Meta+Alt+t');
  await pick(4,3).hover();await dimensions(4,3);await k.press('Enter');
  await k.press('Meta+z');
  await k.press('Meta+Alt+t');await pick(2,2).focus();
  await k.press('ArrowRight');await k.press('ArrowDown');
  // A newly mounted grid can appear under a stationary pointer. Recreate
  // the boundary event separately from a deliberate pointer movement.
  const rect=await pick(4,3).boundingBox();
  await pick(4,3).dispatchEvent('pointerenter',{pointerType:'mouse',clientX:rect.x+rect.width/2,
    clientY:rect.y+rect.height/2,bubbles:false});
  await dimensions(3,3);
  await k.press('Enter');
  assert.equal(await q('.grid-editor tr').count(),3);
  assert.equal(await q('.grid-editor th').count(),3);
  await k.press('Meta+z');assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),['',false]);

  await k.press('Meta+Alt+t');await pick(2,2).focus();await k.press('ArrowRight');
  await pick(5,1).hover();await dimensions(5,1);
  await k.press('Enter');
  assert.equal(await q('.grid-editor tr').count(),5);
  assert.equal(await q('.grid-editor th').count(),1);
});
console.log('Keyboard table selection survives a late pointer boundary, actual movement restores pointer control');
