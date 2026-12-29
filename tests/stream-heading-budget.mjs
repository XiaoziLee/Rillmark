import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,_f,q)=>{
  p.setDefaultTimeout(16000);
  await p.addInitScript(()=>{
    window.writes=[];
    window.ipc={postMessage:s=>{
      const req=JSON.parse(s);
      if(req.op==='readWindow'){
        const {documentId,id,first,count}=req;
        Promise.all(Array.from({length:count},(_,i)=>readWebPage(source,first+i))).then(
          pages=>rillNative({type:'windowData',id,documentId,pages}));
      }
      if(['liveSavePages','savePages'].includes(req.op))writes.push(req);
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  assert.deepEqual(await p.evaluate(()=>{
    const change={before:'a'.repeat(1024*1024),after:'b'.repeat(1024*1024)};
    const tiny={before:'# ',after:''};
    return [[change],[{...change,after:'文'+change.after.slice(1)}],Array(32).fill(tiny),Array(33).fill(tiny)]
      .map(pageHistory.exceedsSave);
  }),[false,true,false,true]);
  await p.evaluate(async()=>{
    // Four CJK characters and a CRLF. UTF-16 length alone would miss the limit.
    const row='正文段落'+'文'.repeat(21840)+'  \r\n';
    if(new TextEncoder().encode(row).length!==65536)throw Error('fixture size');
    window.source=new File([row.repeat(44)],'跨页预算.md');
    rillNative({type:'opened',documentId:1,liveSave:true,liveUndo:true,...await readWebPage(source,0)});
    state.raw=true;
    await flow.jump({page:0,offset:0});
  });
  const ready=()=>p.waitForFunction(()=>!!streamSelection.current?.data&&!streamSelection.current.formatting&&!flow.reading);
  async function select(pages){
    await p.evaluate(n=>streamSelection.select({page:n-1,offset:8},{page:0,offset:0}),pages);
    await ready();
  }
  const dialog=q('#heading-history');
  await select(2);
  await k.press('Control+3');await ready();
  assert.equal(await dialog.count(),0);
  const first=await p.evaluate(()=>pageHistory.pendingHistory().history[0].length);
  assert.equal(first,2);
  await k.press('Control+z');await ready();
  await select(17);
  await k.press('Control+3');await dialog.waitFor();
  assert.match(await dialog.textContent(),/2 MiB.*保存后可能无法撤销.*自动保存/);
  assert.equal(await p.evaluate(()=>document.activeElement.textContent),'取消');
  await k.press('Escape');await ready();
  const checkCancelled=async()=>assert.deepEqual(await p.evaluate(()=>[
    dirty,pageEdits.size,writes.length,streamSelection.current.span.direction,document.activeElement.id
  ]),[false,0,0,'backward','stream-selection']);
  await checkCancelled();
  await k.press('Control+3');await dialog.waitFor();
  await p.evaluate(()=>saveFile());
  await dialog.locator('button').first().click();await ready();
  await checkCancelled();
  // Cancelling the warning cannot destroy a pre-existing redo branch.
  await k.press('Control+y');await ready();
  assert.equal(await p.evaluate(()=>pageEdits.size),2);
  await k.press('Control+z');await ready();
  await select(17);
  await k.press('Control+3');await dialog.waitFor();
  await dialog.locator('button').last().click();await ready();
  assert.deepEqual(await p.evaluate(()=>[pageEdits.size,pageHistory.pendingHistory().history.length,writes.length]),
    [17,0,0]);
  await k.press('Control+z');await ready();
  await checkCancelled();
  await k.press('Control+y');await ready();
  await k.press('Control+s');
  assert.deepEqual(await p.evaluate(()=>[writes.length,writes[0].op,writes[0].patches.length,writes[0].history.length]),
    [1,'liveSavePages',17,0]);
});
console.log('Desktop warns before a heading edit cannot survive the cross-save undo budget');
