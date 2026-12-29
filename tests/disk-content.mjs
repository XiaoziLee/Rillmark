import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.clock.install();
  await p.addInitScript(()=>{
    window.sent=[];
    window.ipc={postMessage:text=>sent.push(JSON.parse(text))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const reply=m=>p.evaluate(m=>rillNative(m),m);
  const latest=()=>p.evaluate(()=>sent.filter(m=>m.op==='checkDisk').at(-1));
  const manual=async()=>{
    await p.evaluate(()=>diskChanges.check(true));
    return latest();
  };
  const report=async(status,checked)=>{
    const {id,documentId}=await latest();
    await reply({type:'diskCheck',id,documentId,status,checked});
  };
  const tick=()=>p.clock.fastForward(4200);
  const keep=async()=>{
    await q('#disk-keep').click();
    await q('#disk-review').waitFor({state:'detached'});
  };
  const warning=q('#disk-warning'),toast=q('#toast');
  const base={type:'opened',name:'磁盘稿.md',text:'',size:0,documentId:11};
  await reply(base);await f.fill('不发送我的新输入');
  assert.deepEqual(await manual(),{op:'checkDisk',documentId:11,id:1,bases:[]});
  await report('modified',0);
  await keep();
  await tick();
  assert.ok(!('bases' in await latest()));
  await report('current');
  assert.ok(await warning.isVisible());
  await q('#save').click();await keep();
  assert.equal(await p.evaluate(()=>sent.some(m=>m.op==='save')),false);
  assert.deepEqual((await manual()).bases,[]);
  await report('current',0);
  assert.match(await toast.innerText(),/全文没有变化/);
  assert.ok(await warning.isHidden());
  assert.equal(await f.inputValue(),'不发送我的新输入');
  const large={...base,documentId:12,large:true,offset:0,page:0,next:65536,size:48*65536,
    text:'\ufeff首行\r\n\r\n'+'x'.repeat(65523)};
  await reply(large);await k.press('Control+Home');await f.fill('待保存');
  await p.evaluate(()=>{
    for(let page=1;page<44;page++)pageEdits.set(page,{page,original:'原稿'+page,text:'编辑'+page});
  });
  const rows=(await manual()).bases;
  assert.equal(rows.length,16);
  assert.equal(new Set(rows.map(([n])=>n)).size,16);
  assert.deepEqual(rows[0],[0,large.text]);
  assert.ok(rows.slice(1).every(([n,text])=>text==='原稿'+n));
  await report('modified',16);await keep();
  await p.evaluate(()=>{for(let n=1;n<16;n++)pageEdits.delete(n)});
  await tick();
  assert.equal((await latest()).bases,undefined);
  await report('current');
  assert.ok(await warning.isVisible());
  assert.deepEqual((await manual()).bases,rows);
  await report('current',16);
  assert.ok(await warning.isVisible());
  await report('current',16);
  await report('current',12);
  assert.ok(await warning.isHidden());
  assert.match(await toast.innerText(),/44 个区段.*未检查其余/);
  assert.ok(await p.evaluate(()=>dirty&&pageEdits.get(0).text.startsWith('\ufeff待保存\r\n')));
  // Two checks overlap. The first reads a segment that has left the
  // changed-page set by the time it replies. The queued request must
  // sample that exact original before it can discharge this conflict.
  const moved=await manual();
  assert.ok(moved.bases.some(([n])=>n===16));
  await p.evaluate(()=>{for(let n=16;n<31;n++)pageEdits.delete(n)});
  assert.equal((await manual()).id,moved.id);
  await report('modified',16);
  const queued=await latest();
  assert.notEqual(queued.id,moved.id);
  assert.deepEqual(queued.bases.map(r=>r[0]),moved.bases.map(r=>r[0]));
  assert.deepEqual(queued.bases,moved.bases);
  assert.ok(await warning.isVisible());
  await report('current',14);
  assert.ok(await warning.isVisible());
  assert.deepEqual((await manual()).bases,moved.bases);
  await report('current',16);
  await report('current',13);
  assert.ok(await warning.isHidden());
  await reply({...base,documentId:13});
  assert.deepEqual((await manual()).bases,[]);
  await report('current',0);
  assert.ok(await warning.isHidden());
});
console.log('Explicit byte checks use only saved text, pin conflicts across polls and bound long-file samples');
