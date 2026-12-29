import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.clock.install();
  await p.addInitScript(()=>{
    window.sent=[];
    window.ipc={postMessage:text=>sent.push(JSON.parse(text))};
    localStorage.setItem('rillmark.autoSave','{"minutes":1}');
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const reply=info=>p.evaluate(info=>rillNative(info),info);
  const sends=op=>p.evaluate(op=>sent.filter(m=>m.op===op),op);
  const check=async status=>{
    await p.clock.fastForward(4300);
    await reply({...((await sends('checkDisk')).at(-1)),type:'diskCheck',status});
  };
  const warning=q('#disk-warning');
  await reply({type:'opened',name:'跟踪.md',text:'',size:0,documentId:65});
  await f.fill('保留编辑');
  await check('unavailable');assert.ok(await warning.isVisible());
  await check('missing');assert.match(await warning.innerText(),/移动或删除/);
  await check('modified');
  await p.clock.fastForward(64000);
  assert.deepEqual(await sends('save'),[]);
  await check('current');
  assert.ok(await warning.isHidden());
  assert.equal(await f.inputValue(),'保留编辑');
  // A transient outage should not leave a permanent silent hold or send
  // an immediate write. Ordinary polling must not keep resetting the timer.
  await p.clock.fastForward(30000);
  assert.deepEqual(await sends('save'),[]);
  await check('current');
  await p.clock.fastForward(31000);
  assert.deepEqual(await sends('save'),[{op:'save',documentId:65,text:'保留编辑'}]);
  // A real failure still requires manual intervention even after a later
  // external alert goes away.
  await reply({type:'error',message:'写入失败'});
  await check('modified');assert.ok(await warning.isVisible());
  await check('current');assert.ok(await warning.isHidden());
  await f.fill('写入失败后修改');
  await p.clock.fastForward(64000);
  assert.equal((await sends('save')).length,1);
  await k.press('Control+s');
  assert.equal((await sends('save')).at(-1).text,'写入失败后修改');
  await reply({type:'saved',name:'跟踪.md'});
  await f.fill('新的修改');await p.clock.fastForward(64000);
  assert.equal((await sends('save')).at(-1).text,'新的修改');
});
console.log('Recoverable disk holds and explicit write failures preserve separate autosave decisions OK');
