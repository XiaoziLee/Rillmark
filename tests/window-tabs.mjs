import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  // A web tab keeps browser shortcuts and never sends a native tab command.
  await p.evaluate(()=>runMenu('new-tab'));
  assert.equal(p.context().pages().length,1);
  await p.addInitScript(()=>{
    window.outbox=[];
    window.ipc={postMessage:raw=>outbox.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(()=>rillNative({type:'opened',name:'稿件.md',documentId:7,size:0,text:''}));
  await f.fill('独立草稿🙂');
  await f.evaluate(el=>el.setSelectionRange(2,4,'backward'));
  const sendMenu=command=>p.evaluate(command=>rillNative({type:'menu',command}),command);
  const sent=()=>p.evaluate(()=>outbox.filter(m=>['newWindow','switchWindow'].includes(m.op)));
  await sendMenu('new-window');
  await sendMenu('new-tab');
  await sendMenu('tab-next');
  await sendMenu('tab-prev');
  await sendMenu('merge-tabs');
  await sendMenu('split-tab');
  assert.deepEqual(await sent(),[
    {op:'newWindow',documentId:7},
    {op:'newWindow',documentId:7,tab:true},
    {op:'switchWindow',action:'tab',backward:false,documentId:7},
    {op:'switchWindow',action:'tab',backward:true,documentId:7},
    {op:'switchWindow',action:'mergeTabs',documentId:7},
    {op:'switchWindow',action:'splitTab',documentId:7}
  ]);
  await f.dispatchEvent('compositionstart');
  await sendMenu('split-tab');
  await sendMenu('new-tab');
  await sendMenu('tab-next');
  await f.dispatchEvent('compositionend');
  await sendMenu('windows');
  await q('#window-list').waitFor();
  await sendMenu('merge-tabs');
  await sendMenu('new-tab');
  await sendMenu('tab-prev');
  await k.press('Escape');
  assert.equal((await sent()).filter(m=>m.op==='newWindow').length,2);
  assert.equal((await sent()).filter(m=>m.action==='tab').length,2);
  assert.equal((await sent()).filter(m=>['splitTab','mergeTabs'].includes(m.action)).length,2);
  assert.equal(await f.inputValue(),'独立草稿🙂');
  assert.deepEqual(await f.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]),[2,4,'backward']);
});
