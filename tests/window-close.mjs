import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.outbox=[];
    window.ipc={postMessage:raw=>outbox.push(JSON.parse(raw))};
  });
  await p.reload();await p.waitForSelector('body[data-ready]');
  await p.evaluate(()=>rillNative({type:'opened',name:'待保存.md',documentId:7,size:0,text:''}));
  const check=(token,id=7)=>p.evaluate(([t,i])=>rillPrepareClose(t,i),[token,id]);
  const resume=token=>p.evaluate(token=>rillResumeClose(token),token);
  assert.equal(await check(1,6),0);
  assert.equal(await check(2),1);
  await resume(2);
  await f.fill('保留🙂本地编辑');
  await f.evaluate(el=>el.setSelectionRange(2,4,'backward'));
  assert.equal(await check(3),2);
  assert.equal(await check(4),0);
  await p.evaluate(()=>rillNative({type:'cancelled'}));
  await resume(1);
  assert.ok(await p.evaluate(()=>switching&&windowClosing.held&&document.body.inert&&outbox.some(m=>m.op==='draft')));
  await k.press('Control+n');
  await resume(3);
  assert.deepEqual(await f.evaluate(el=>[document.activeElement===el,el.selectionStart,el.selectionEnd,el.selectionDirection]),[true,2,4,'backward']);
  assert.ok(await p.evaluate(()=>dirty&&!switching&&!document.body.inert&&!outbox.some(m=>m.op==='new')));
  await q('#save').click();
  assert.equal(await check(5),0);
  await p.evaluate(()=>rillNative({type:'cancelled'}));
  assert.equal(await f.inputValue(),'保留🙂本地编辑');
  await p.evaluate(()=>{composing=true});
  assert.equal(await check(6),0);
  await p.evaluate(()=>{composing=false});
  assert.equal(await check(7),2);
  await resume(7);
  assert.equal(await f.inputValue(),'保留🙂本地编辑');
});
