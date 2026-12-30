import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const tex='\\('+Array(11).fill('u_{1}+v_{2}').join('+')+'\\)';
  const text='测量结果（'+tex+'）。继续写。下一组（'+tex+'）。';
  const strips=q('.mac-math-strip');
  const show=async pos=>p.evaluate(async({pos,text})=>{
    loadFile({name:'长式.md',text});draw(pos);await document.fonts.ready;
  },{pos,text});
  const visible=async pos=>{
    await p.waitForFunction(pos=>{
      const c=active?.node.querySelector('.inline-caret'),box=c?.closest('.mac-math-strip');
      if(!box||active.field.selectionStart!==pos)return false;
      const b=box.getBoundingClientRect(),x=c.getBoundingClientRect().left;
      return x>=b.left&&x<b.right&&scrollPane.scrollLeft===0;
    },pos);
  };
  const end=text.indexOf('）');
  await show(end);
  await visible(end);
  const retained=await strips.first().elementHandle();
  await k.press('ArrowRight');await visible(end+1);
  assert.ok(await retained.evaluate(box=>box.isConnected&&box.contains(active.node.querySelector('.inline-caret'))));
  await k.press('ArrowLeft');await visible(end);
  // Manual pan can leave the caret out of sight without changing width.
  // Moving it again must reveal it in the very same strip.
  await strips.first().evaluate(box=>box.scrollLeft=0);
  await p.waitForFunction(()=>!paper.querySelector('.mac-math-strip').scrollLeft);
  await k.press('ArrowRight');await visible(end+1);
  assert.ok(await retained.evaluate(box=>box.isConnected&&box.scrollLeft>0));
  await k.press('ArrowLeft');await visible(end);
  await k.insertText('米');
  assert.equal(await p.evaluate(()=>serialized()),text.slice(0,end)+'米'+text.slice(end));
  await k.press('Meta+z');
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  await visible(end);
  await show(text.indexOf(tex));await visible(text.indexOf(tex));
  await show(text.indexOf('继续')+1);
  await p.waitForFunction(()=>paper.querySelectorAll('.mac-pan-end').length===2);
  await strips.first().evaluate(box=>box.scrollLeft=201);
  await p.waitForFunction(()=>paper.querySelector('.mac-pan-start.mac-pan-end'));
  await k.press('ArrowRight');
  await p.waitForFunction(()=>active.node.querySelector('.inline-sheet')?.layout?.caret===active.field.selectionStart);
  await p.waitForFunction(()=>paper.querySelector('.mac-pan-start.mac-pan-end'));
  const positions=()=>strips.evaluateAll(nodes=>nodes.map(n=>Math.round(n.scrollLeft)));
  assert.deepEqual(await positions(),[201,0],'identical formulas pan independently');
  await k.insertText('向');
  await p.waitForFunction(()=>paper.querySelector('.mac-pan-start.mac-pan-end'));
  assert.deepEqual(await positions(),[201,0]);
  assert.equal(await p.evaluate(()=>serialized()),text.replace('继续','继续向'));
  // At the end of a scroll the final glyph stays visible.
  await strips.first().evaluate(box=>box.scrollLeft=box.scrollWidth);
  await p.waitForFunction(()=>paper.querySelector('.mac-pan-start:not(.mac-pan-end)'));
  assert.equal(await p.evaluate(()=>scrollPane.scrollLeft),0);
  await show(text.indexOf('继续')+1);
  assert.deepEqual(await positions(),[0,0],'a newly opened document starts at the left edge');
  await p.evaluate(()=>loadFile({name:'短式.md',text:'短式（\\(x\\)）。'}));
  await q('.mac-math-strip').waitFor();
  assert.equal(await q('.mac-pan-start,.mac-pan-end').count(),0);
},{width:430,height:540});
console.log('Mac wide math keeps bracket carets visible, remembers manual panning per occurrence and clears it on open');
