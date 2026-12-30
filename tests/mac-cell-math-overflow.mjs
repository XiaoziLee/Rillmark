import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCells} from './helpers/mac-cells.mjs';

await test(async(p,k,f,q)=>{
  const {open,select,menu,cell,expect}=await macCells(p,k,q);
  await p.evaluate(()=>state.inline=true);
  const expr='\\frac{\\sin\\theta}{\\cos\\theta}+\\sqrt{x^2+y^2}',raw='$'+expr+'$';
  const bar=q('.mac-tex-float'),full=bar.locator('.mac-cell-tex-source');
  const settle=()=>p.evaluate(async()=>{
    await document.fonts.ready;
    for(let i=0;i<3;i++)await new Promise(requestAnimationFrame);
  });
  const frame=()=>cell.evaluate(el=>{const r=el.closest('tr').getBoundingClientRect();return [r.y,r.height]});
  for(const mode of ['short','dense','fragment','paged']){
    const check=await open(mode,raw);
    await settle();
    const before=await frame();
    await select(1,expr.length+1);
    await full.waitFor();await settle();
    assert.equal(await full.textContent(),expr);
    assert.equal(await full.locator('span').textContent(),expr);
    assert.equal(await full.getAttribute('aria-hidden'),'true');
    assert.deepEqual(await frame(),before);
    const bounds=await bar.boundingBox();
    assert.ok(bounds.x>=0&&bounds.x+bounds.width<=432&&bounds.y>=0&&bounds.y+bounds.height<=536,JSON.stringify(bounds));
    assert.equal(await full.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
    await check(raw);
    await k.press('ArrowRight');await expect(raw,1+expr.length);
    await settle();assert.equal(await full.locator('span').textContent(),'');
    await select(1,1+expr.length);
    await k.insertText('x');await check('$x$');
    assert.equal(await full.count(),0);
    await menu('undo');await expect(raw,1,expr.length+1);
    await full.waitFor();await check(raw);
    await k.press('Escape');assert.equal(await full.count(),0);
  }
  // A wide rendered equation can be hundreds of pixels wider than its
  // edit source. Clicking the denominator must still reveal the source.
  const wide='a+'.repeat(96)+'\\frac{\\sin\\theta}{\\cos\\theta}';
  const text='### Height\n\n| Index | Formula | Result |\n| --- | --- | ---: |\n| a | $'+wide+'$ | 1 |\n\nAnother paragraph.';
  await p.evaluate(text=>loadFile({name:'Wide.md',text}),text);
  await q('tbody mfrac mi').last().click();await full.waitFor();await settle();
  assert.equal(await full.textContent(),wide);
  assert.ok(await p.evaluate(()=>{
    const a=document.querySelector('.mac-inline-tex').getBoundingClientRect();
    const b=document.querySelector('.grid-scroll').getBoundingClientRect();
    return Math.min(a.right,b.right)-Math.max(a.left,b.left)>b.width/2;
  }));
  await k.press('ArrowRight');await settle();
  assert.ok(await full.evaluate(el=>{
    const box=el.getBoundingClientRect(),end=el.querySelector('span').getBoundingClientRect();
    return el.scrollTop>0&&end.top>=box.top&&end.bottom<=box.bottom;
  }));
  // The typeset equation is wider than its TeX. Pan to the empty
  // right edge of this cell until no part of the source is visible.
  await p.evaluate(()=>paper.querySelector('.grid-scroll').scrollLeft=100000);await settle();
  assert.equal(await bar.isVisible(),false);
  assert.ok(await p.evaluate(()=>{
    const g=paper.querySelector('.grid-scroll');
    return Math.abs(g.scrollLeft+g.clientWidth-g.scrollWidth)<2;
  }));
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
},{width:432,height:536});
console.log('Clipped cell TeX appears intact without moving rows. Wide equations reveal the clicked range and preserve manual pan');
