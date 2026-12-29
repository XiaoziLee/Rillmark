import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(10000);
  await p.clock.install();
  await p.addInitScript(()=>{
    window.sent=[];
    window.ipc={postMessage:s=>sent.push(JSON.parse(s))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const probe=()=>p.evaluate(()=>sent.filter(m=>m.op==='checkDisk').at(-1));
  const check=async()=>{await p.evaluate(()=>diskChanges.check(true));return probe()};
  const answer=(request,status='current',checked=request.bases.length,mismatchPage)=>p.evaluate(
    data=>rillNative(data),{type:'diskCheck',documentId:request.documentId,id:request.id,status,checked,mismatchPage});
  const open=async id=>{
    await p.evaluate(id=>{
      rillNative({type:'opened',name:'长稿.md',documentId:id,large:true,size:60*65536,
        offset:0,next:65536,page:0,text:'x'.repeat(65536)});
      for(let page=1;page<42;page++)pageEdits.set(page,{page,original:'原件'+page,text:'输入'+page});
      status();
    },id);
  };
  const warning=q('#disk-warning'),toast=q('#toast');
  await open(9);
  const first=await check();await answer(first);
  const second=await probe();
  assert.notEqual(first.id,second.id,'a manual check must continue beyond the first 16 edited sections');
  await answer(first,'modified');
  assert.ok(await warning.isHidden(),'out-of-order response');
  await answer(second);const last=await probe();
  assert.deepEqual([first,second,last].map(x=>x.bases.length),[16,16,10]);
  const inspected=[first,second,last].flatMap(x=>x.bases);
  assert.equal(new Set(inspected.map(([n])=>n)).size,42);
  assert.ok(inspected.slice(1).every(([n,text])=>text==='原件'+n));
  await answer(last,'modified',10,40);
  const selected=q('#disk-review select');
  assert.equal(await selected.inputValue(),'40');
  assert.match(await selected.locator('option:checked').textContent(),/第 41 区段 · 已修改 · 上次核对有差异/);
  const show=async local=>{
    await q('#disk-compare').click();
    const request=await p.evaluate(()=>sent.filter(m=>m.op==='previewDisk').at(-1));
    assert.equal(request.page,40);
    await p.evaluate(m=>rillNative(m),{...request,type:'diskPreview',text:'外部40',fragment:true});
    assert.equal(await q('#disk-review mark').first().textContent(),local);
    assert.equal(await q('#disk-review mark').last().textContent(),'外部40');
  };
  await show('输入40');
  await q('#disk-keep').click();
  await q('#disk-review').waitFor({state:'detached'});
  assert.ok(await warning.isVisible());
  // The offending batch must remain pinned, even after those edits disappear.
  await p.evaluate(()=>{for(let n=32;n<42;n++)pageEdits.delete(n)});
  await warning.click();
  assert.equal(await selected.inputValue(),'40');
  assert.equal(await selected.locator('option:checked').textContent(),'第 41 区段 · 上次核对有差异');
  await show('原件40');
  assert.ok(await p.evaluate(()=>!pageEdits.has(40)&&pageEdits.get(31).text==='输入31'&&dirty));
  await q('#disk-keep').click();
  await q('#disk-review').waitFor({state:'detached'});
  const retry=await check();
  assert.deepEqual(retry.bases.slice(0,10),last.bases);
  await answer(retry);
  assert.ok(await warning.isVisible());
  const short=await probe();await answer(short,'current',1);
  assert.ok(await warning.isVisible());
  assert.match(await toast.textContent(),/未完成/);
  const fresh=await check();await answer(fresh);
  const middle=await probe();await answer(middle);
  const end=await probe();
  await p.evaluate(()=>pageEdits.set(49,{page:49,original:'原件49',text:'输入49'}));
  await answer(end);
  assert.ok(await warning.isVisible());
  assert.match(await toast.textContent(),/范围已变化/);
  const final=await check();await answer(final);await answer(await probe());await answer(await probe());
  assert.ok(await warning.isHidden());
  assert.match(await toast.textContent(),/43 个区段.*未检查其余/);
  assert.ok(await p.evaluate(()=>pageEdits.get(49).text==='输入49'&&dirty));

  const old=await check();await answer(old);
  const abandoned=await probe();
  await open(10);await answer(abandoned,'modified');
  assert.ok(await warning.isHidden());
  assert.equal((await probe()).id,abandoned.id);
  await p.clock.fastForward(4500);
  const poll=await probe();
  assert.equal(poll.documentId,10);
  assert.equal(poll.bases,undefined,'periodic polling stays metadata-only');
  await answer(poll,'current',0);
  // Ignore a reported number outside the requested batch, even if that
  // page is edited and available locally. Never fabricate a comparison.
  const invalid=await check();
  assert.ok(!invalid.bases.some(([n])=>n===40));
  await answer(invalid,'modified',invalid.bases.length,40);
  assert.equal(await selected.inputValue(),'0');
  assert.doesNotMatch(await selected.textContent(),/上次核对有差异/);
});
console.log('Manual disk checks cover all edited originals in batches, preserve unresolved conflicts and stop at document changes');
