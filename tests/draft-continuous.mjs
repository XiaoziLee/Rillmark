import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const start=new Date('2026-01-01T00:00:00Z');
  await p.clock.install({time:start});
  await p.addInitScript(()=>{
    window.log=[];
    window.__rillFileTickets=1;
    window.ipc={postMessage:raw=>log.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  await p.clock.pauseAt(new Date(+start+60000));
  const tick=ms=>p.clock.fastForward(ms);
  const drafts=()=>p.evaluate(()=>log.filter(m=>m.op==='draft'));
  const receipt=draftTicket=>p.evaluate(draftTicket=>rillNative({type:'draftSaved',draftTicket}),draftTicket);
  const warn=q('#name[data-draft-warning]');
  for(let i=0;i<7;i++){
    await f.fill('连续输入 '+i);
    if(i<6)await tick(400);
  }
  await tick(99);
  assert.deepEqual(await drafts(),[]);
  await tick(1);
  const [first]=await drafts();
  assert.equal(first.text,'连续输入 6');
  await receipt(first.draftTicket);
  await tick(1000);assert.equal((await drafts()).length,1);
  await f.fill('短暂停顿');
  await tick(499);assert.equal((await drafts()).length,1);
  await tick(1);assert.equal((await drafts()).length,2);
  // Lose every reply. Even newer submissions must not postpone the
  // warning forever or let a late acknowledgement clear it.
  for(let i=1;i<=9;i++){
    await f.fill('后续输入 '+i);
    await tick(2000);
  }
  const stale=(await drafts()).at(-1);
  assert.equal(stale.text,'后续输入 9');
  assert.equal(await warn.count(),0);
  await tick(1999);
  assert.equal(await warn.count(),0);
  await tick(1);
  assert.match(await warn.getAttribute('title'),/未收到/);
  await receipt(stale.draftTicket);
  assert.equal(await warn.count(),1);
  await tick(1500);
  const retry=(await drafts()).at(-1);
  assert.ok(retry.draftTicket>stale.draftTicket&&retry.text===stale.text);
  await receipt(retry.draftTicket);
  assert.equal(await warn.count(),0);
  await tick(30000);
  assert.deepEqual((await drafts()).at(-1),retry);
  assert.ok(await p.evaluate(()=>dirty&&state.saved===''&&!log.some(m=>m.op.startsWith('save'))));
});
console.log('Continuous edits checkpoint within 2.5 seconds and cannot suppress a missing recovery acknowledgement');
