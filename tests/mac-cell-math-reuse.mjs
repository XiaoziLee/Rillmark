import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCells} from './helpers/mac-cells.mjs';

await test(async(p,k,f,q)=>{
  const {open,select}=await macCells(p,k,q);
  await p.evaluate(()=>{
    state.inline=true;
    const original=call;
    call=req=>{
      const out=original(req);
      if(window.calls){
        if(req.op==='rebaseInline')calls[out?'hit':'miss']++;
        if(req.op==='mathRuns'&&req.math?.locate)calls.render++;
      }
      return out;
    };
  });
  for(const mode of ['short','fragment','paged']){
    const expr='\\frac{a}{b}',formula='$'+expr+'$';
    const text='Wind. '+formula+' and '+formula+'.',check=await open(mode,text);
    await select(4);
    await p.evaluate(()=>{
      window.prior=[...document.querySelectorAll('.mac-cell-sheet math')];
      window.calls={hit:0,miss:0,render:0};
    });
    await k.insertText('🌊');await k.type('ward');
    const updated=text.replace('Wind','Wind🌊ward');
    await check(updated);
    const hits=await p.evaluate(()=>[window.calls,prior.length,prior.every(m=>m.isConnected)]);
    assert.ok(hits[0].hit>=5,JSON.stringify(hits));
    assert.deepEqual(hits.slice(1),[2,true]);
    assert.equal(hits[0].render,0);
    const pos=updated.lastIndexOf(expr);
    await select(pos,pos+expr.length);
    await k.insertText('z^3');await check(updated.replace('and '+formula,'and $z^3$'));
    await k.press('ArrowRight');
    assert.equal(await q('.mac-cell-sheet msup').textContent(),'z3');
    assert.equal(await q('.mac-cell-sheet mfrac').count(),1);
    assert.equal(await p.evaluate(()=>calls.miss>0&&calls.render>0&&prior[0].isConnected),true);
    await k.press('Meta+z');await check(updated);
  }
});
console.log('Repeated equations keep both MathML nodes during prose edits and invalidate on a TeX edit');
