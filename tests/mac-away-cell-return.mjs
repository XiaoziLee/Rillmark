import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macTableWindow} from './helpers/mac-cell-file.mjs';

await test(async(p,k,f,q)=>{
  const n=17500;
  const {cell,settle}=await macTableWindow(p,k,q,n);
  await q('#scroll').hover();
  const wheel=async delta=>{
    await p.mouse.wheel(0,delta);await settle();
    return p.evaluate(()=>{
      const r=original.getBoundingClientRect(),view=scrollPane.getBoundingClientRect();
      const row=[...paper.querySelectorAll('.flow-run:not(.parked-field) tbody tr')]
        .find(tr=>tr.getBoundingClientRect().bottom>view.top);
      return {
        parked:flow.parkedField===original,focused:document.activeElement===original,
        visible:active?.fragmentCell?.input===original&&r.top>=view.top&&r.bottom<=view.bottom,
        row:Number(row?.cells[0].textContent.slice(1)),
      };
    });
  };
  let cursor;
  for(let i=0;i<42&&!cursor?.parked;i++)cursor=await wheel(4500);
  assert.ok(cursor.parked&&cursor.focused&&cursor.row>n);
  for(let i=0;i<90&&!cursor.visible;i++){
    const delta=cursor.row-n;
    cursor=await wheel(delta>120?-3950:delta>18?-615:delta>=0?-280:delta<-12?270:-185);
  }
  assert.ok(cursor.visible&&cursor.focused,JSON.stringify(cursor));
  assert.deepEqual(await cell.evaluate(t=>[t.closest('tr').cells[0].textContent,
    t.selectionStart,t.selectionEnd,t.selectionDirection]),['r17500',0,2,'backward']);
  const before=await p.evaluate(()=>state.text);
  await k.press('Delete');await settle();
  assert.equal(await cell.inputValue(),'7500');
  assert.ok(await p.evaluate(s=>state.text===s.replace('| v17500 |','| 7500 |')&&dirty,before));
  await k.press('Meta+z');await settle();
  assert.equal(await cell.inputValue(),'v17500');
  assert.ok(await p.evaluate(s=>state.text===s&&!dirty&&!pageEdits.size,before));
},{width:830,height:760});
console.log('Reversing the wheel reattaches the original Mac cell and backward selection across table fragments');
