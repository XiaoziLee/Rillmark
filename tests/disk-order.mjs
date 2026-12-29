import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.clock.install();
  await p.addInitScript(()=>{
    window.sent=[];
    window.ipc={postMessage:text=>sent.push(JSON.parse(text))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const reply=info=>p.evaluate(info=>rillNative(info),info);
  const sends=op=>p.evaluate(op=>sent.filter(m=>m.op===op),op);
  const latest=async()=>(await sends('checkDisk')).at(-1);
  const report=async(status,task)=>reply({...task||await latest(),type:'diskCheck',status});
  const file={type:'opened',name:'手稿.md',text:'',size:0,documentId:93};
  await reply(file);await f.fill('手稿保留');
  await p.clock.fastForward(4300);
  const early=await latest(),warning=q('#disk-warning'),review=q('#disk-review');
  assert.equal(early.id,1);
  await p.evaluate(()=>{diskChanges.check(true);diskChanges.check(true)});
  assert.equal((await sends('checkDisk')).length,1);
  // The OS checked before the user changed the file in another application.
  // Complete that old poll, then issue exactly one new manual probe.
  await report('current',early);
  const fresh=await latest();
  assert.notEqual(early.id,fresh.id);
  assert.equal((await sends('checkDisk')).length,2);
  assert.doesNotMatch(await q('#toast').textContent(),/没有变化/);
  await report('current',early);
  await report('modified',fresh);
  assert.ok(await review.isVisible());
  await q('#disk-keep').click();
  await p.clock.fastForward(4300);
  const queued=await latest();
  assert.notEqual(queued.id,fresh.id);
  await warning.click();await q('#disk-compare').click();
  const preview=(await sends('previewDisk')).at(-1);
  await report('current',queued);
  // A reply to a background probe must not dismiss a newer user review.
  assert.ok(await review.isVisible());
  assert.ok(await warning.isVisible());
  await reply({...preview,type:'diskPreview',text:'对照原件',size:12});
  assert.ok(await q('#disk-reload').isVisible());
  await k.press('Escape');await review.waitFor({state:'detached'});
  await p.clock.fastForward(700);
  const after=await latest();
  assert.notEqual(after.id,queued.id);
  await report('current',after);assert.ok(await warning.isHidden());
  assert.equal(await f.inputValue(),'手稿保留');
  await p.clock.fastForward(4300);
  const old=await latest();
  await p.evaluate(()=>diskChanges.check(true));
  await reply({...file,documentId:94});
  const count=(await sends('checkDisk')).length;
  await report('modified',old);
  assert.equal((await sends('checkDisk')).length,count);
  assert.ok(await warning.isHidden());
});
console.log('User checks supersede earlier probes, preserve open comparisons and never follow a switched file OK');
