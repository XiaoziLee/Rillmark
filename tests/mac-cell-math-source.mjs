import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCells} from './helpers/mac-cells.mjs';

async function glyph(panel,index){
  return panel.evaluate((node,n)=>{
    const it=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
    for(let t;t=it.nextNode();){
      if(n>=t.length){n-=t.length;continue}
      const r=new Range();
      r.setStart(t,n);r.setEnd(t,n+1);
      const b=r.getBoundingClientRect();
      return [b.left+b.width*.2,b.top+b.height*.5];
    }
    throw Error('Character outside preview');
  },index);
}
await test(async(p,k,f,q)=>{
  const {open,select,cell,expect,menu}=await macCells(p,k,q);
  await p.evaluate(()=>state.inline=true);
  const full=q('.mac-cell-tex-source');
  const expr='\\frac{\\sin\\theta}{\\cos\\theta}+\\sqrt{x^2+y^2}';
  const index=expr.lastIndexOf('\\theta'),end=index+6;
  for(const mode of ['short','dense','fragment','paged']){
    const start='🌙\\| $'+expr+'$ / $',tail='$ **T**';
    const a=start.length-1,body=start.replace('\\|','|')+expr+tail;
    const check=await open(mode,start+expr+tail);
    await select(a,a+expr.length);await full.waitFor();await full.hover();
    await p.mouse.click(...await glyph(full,index));
    await expect(body,a+index);
    await p.keyboard.down('Shift');
    await p.mouse.click(...await glyph(full,end));
    await p.keyboard.up('Shift');
    await expect(body,a+index,a+end,'forward');
    assert.equal(await full.locator('span').textContent(),'\\theta');
    const before=await glyph(full,end),after=await glyph(full,index);
    await p.mouse.move(...before);await p.mouse.down();await p.mouse.move(...after,{steps:6});
    await p.mouse.up();await expect(body,a+index,a+end,'backward');
    const old=await full.elementHandle();
    await k.type('\\phi');
    await check(start+expr.slice(0,index)+'\\phi'+expr.slice(end)+tail);
    await menu('undo');await expect(body,a+index,a+end,'backward');
    await check(start+expr+tail);
    const undo=await full.elementHandle();
    await p.mouse.move(...await glyph(full,index));await p.mouse.down();
    await p.mouse.move(...await glyph(full,end),{steps:3});
    await undo.evaluate(el=>el.dispatchEvent(new PointerEvent('pointercancel',{pointerId:1})));
    await p.mouse.up();await expect(body,a+index,a+end,'backward');
    await select(body.length);
    await full.waitFor({state:'detached'});
    await old.evaluate(el=>{
      for(const type of ['pointerdown','pointerup'])
        el.dispatchEvent(new PointerEvent(type,{pointerId:1,bubbles:true,clientX:15,clientY:20}));
    });
    await old.dispose();await undo.dispose();
    await expect(body,body.length);
    assert.ok(await cell.evaluate(el=>document.activeElement===el));await check(start+expr+tail);
  }
},{width:435,height:560});
console.log('Click, Shift-click and backward drag in the clipped source select the right repeated command without moving focus');
