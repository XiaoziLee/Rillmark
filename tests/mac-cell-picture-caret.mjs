import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCells} from './helpers/mac-cells.mjs';

await test(async(p,k,f,q)=>{
  const {open,expect,menu}=await macCells(p,k,q);
  const raw='![one](./wide.png) '.repeat(5)+' **Tail**';
  const reveal=async()=>p.evaluate(async()=>{
    const c=document.createElement('canvas');c.width=550;c.height=26;
    const img=paper.querySelector('.mac-cell-sheet img');
    receiveImage('./wide.png',c.toDataURL());
    await img.decode();
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
  });
  const box=q('.mac-cell-viewport');
  const measure=()=>box.evaluate(el=>{
    const frame=el.getBoundingClientRect();
    const at=el.querySelector('.inline-caret').getBoundingClientRect();
    return {left:frame.left,right:frame.right,x:at.left,top:frame.top,bottom:frame.bottom,y:at.top,pan:el.scrollLeft};
  });
  for(const mode of ['short','dense','fragment','paged']){
    const check=await open(mode,raw);
    await expect(raw,raw.length);
    const before=await measure();
    await reveal();
    const after=await measure();
    assert.ok(after.pan>before.pan&&after.x>=after.left+4&&after.x<=after.right-4,JSON.stringify({mode,before,after}));
    assert.ok(after.y>=after.top&&after.y<=after.bottom,JSON.stringify(after));
    await check(raw);
    await k.type('!');await check(raw+'!');
    await menu('undo');await check(raw);await expect(raw,raw.length);
  }
  // A delayed response for a departed cell must leave the next one alone.
  await open('short',raw);
  await k.press('Shift+Tab');
  await p.evaluate(()=>{
    const c=document.createElement('canvas');c.width=710;c.height=20;
    receiveImage('./wide.png',c.toDataURL());
  });
  assert.deepEqual(await p.evaluate(()=>[document.activeElement.value,document.activeElement.dataset.col,dirty]),['1','0',false]);
  assert.equal(await box.count(),0);
});
console.log('Late wide images bring the Mac cell caret back into view without changing the source or reclaiming focus');
