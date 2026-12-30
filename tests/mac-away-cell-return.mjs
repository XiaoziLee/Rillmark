import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCellFile} from './helpers/mac-cell-file.mjs';

await test(async(p,k,f,q)=>{
  const {cell}=await macCellFile(p,q,true,true);
  await p.evaluate(async()=>{
    // Rebuild the context for each incoming page, including the table
    // header that was originally encountered several windows earlier.
    const pages=[];
    for(let i=0;i<flow.store.total;i+=12)
      pages.push(...await readWebPages(disk,i,Math.min(12,flow.store.total-i)));
    const contexts=call({op:'scanContext',pages}).pages,send=window.ipc.postMessage;
    window.ipc.postMessage=raw=>{
      const {op,id,documentId,first}=JSON.parse(raw);
      if(op==='readIndex')queueMicrotask(()=>rillNative({type:'indexData',id,documentId,pages:[contexts[first]]}));
      else send(raw);
    };
  });
  const frame=()=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  const settle=async()=>{
    await frame();
    await p.waitForFunction(()=>!flow.reading&&!pageBusy&&!paper.hasAttribute('data-context-pending'));
    await frame();
  };
  // Each padded data row occupies 64 bytes. Approach row 17,500 from
  // the other side so it belongs to a differently split fragment.
  const n=17500;
  await k.press('Escape');await settle();
  await p.evaluate(n=>flow.jump({page:Math.floor(n/1024),offset:0},undefined,false),n);
  await settle();
  await p.evaluate(n=>{
    const at=state.text.indexOf('| r'+n+' |');
    if(at<0)throw Error('Missing starting row');
    draw(at+2,at+2,{fragmentRow:at,col:1});
  },n);
  assert.equal(await cell.inputValue(),'v17500');
  await cell.evaluate(t=>{window.original=t;t.setSelectionRange(0,2,'backward')});
  await settle();await q('#scroll').hover();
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
