import assert from 'node:assert/strict';
import {macWideRange} from './mac-wide-range.mjs';

// A full 64 KiB BOM/CRLF page with the same text near both ends of
// the fixture. Editing the visible lookalike must fail byte comparison.
export async function macAway(p,k,q){
  const {n,head,pages}=await macWideRange(p,k,q,['Mist 👩🏽‍💻e\u0301 over $x^2$','River']);
  const point=(word,delta=0,page=n)=>({page,offset:head.indexOf(word)+delta});
  const focused=()=>p.waitForFunction(()=>active?.field===document.activeElement&&!flow.reading&&
    !paper.hasAttribute('data-context-pending'));
  async function place(from,to=from,backwards=false){
    await p.evaluate(async({from,to,backwards})=>{
      await flow.jump(from,to,true,undefined,{direction:backwards?'backward':'forward'});
    },{from,to,backwards});
    await focused();
    assert.deepEqual(await p.evaluate(()=>[flow.cursor(),flow.cursor(true)]),[from,to]);
  }
  async function away(last=true){
    await p.evaluate(last=>{
      if(active?.field)window.owner=active.field;
      scrollPane.scrollTop=last?scrollPane.scrollHeight:0;
    },last);
    await p.waitForFunction(last=>!active&&!flow.reading&&(last?
      flow.store.pieces.at(-1).page===flow.store.total-1:flow.store.pieces[0].page===0),last);
    assert.ok(await p.evaluate(()=>owner===document.activeElement));
  }
  async function changed(from,to,page=n){
    const expected=pages[page].replace(from,to);
    assert.notEqual(expected,pages[page]);
    const edits=await p.evaluate(()=>sortedPatches());
    assert.equal(edits.length,1);
    const [edit]=edits;
    assert.deepEqual([edit.page,edit.offset,edit.next],[page,page*65536,(page+1)*65536]);
    assert.ok(edit.original===pages[page]&&edit.text===expected,'one exact replacement including original CRLFs and BOM');
  }
  async function undo(){
    await k.press('Meta+z');await focused();
    assert.ok(await p.evaluate(()=>!dirty&&!pageEdits.size));
  }
  async function visible(){
    await focused();
    assert.ok(await p.evaluate(()=>{
      const view=scrollPane.getBoundingClientRect(),y=caretY(active.field);
      return y>=view.top&&y<view.bottom&&!flow.parkedField;
    }));
  }
  return {n,point,place,focused,away,changed,undo,visible};
}
