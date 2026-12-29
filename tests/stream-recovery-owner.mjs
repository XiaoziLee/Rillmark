import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {pendingSelection} from './support/pending-input.mjs';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(10000);
  const text='未入文稿的首字👩🏽‍💻';
  const dialog=q('#stream-input-recovery');
  await pendingSelection(p,q)();
  await k.insertText(text);
  await p.evaluate(()=>{window.failRead=true;release()});
  await dialog.waitFor();
  // An async file picker may still resolve underneath the modal dialog.
  assert.deepEqual(await p.evaluate(()=>[canReplaceDocument(),window.dispatchEvent(
    new Event('beforeunload',{cancelable:true})),dirty,streamInput.pending]),[false,false,false,false]);
  assert.ok(await p.evaluate(async()=>{
    const before=browserFile;
    await webOpen(new File(['其他'],'另一个文件.md'));
    return before===browserFile&&exact(null);
  }));
  assert.equal(await dialog.locator('textarea').inputValue(),text);
  await dialog.getByRole('button',{name:'关闭',exact:true}).click();
  await dialog.waitFor({state:'detached'});
  assert.ok(await p.evaluate(()=>canReplaceDocument()&&window.dispatchEvent(
    new Event('beforeunload',{cancelable:true}))));

  await p.addInitScript(()=>{
    window.outbox=[];
    window.ipc={postMessage:raw=>outbox.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(value=>{
    rillNative({type:'opened',name:'大文件.md',documentId:7,size:4194304,large:true,
      page:0,offset:0,next:65536,text:'a'.repeat(65536)});
    streamSelection.select({page:0,offset:1},{page:5,offset:3});
    streamInput.replace(value);
    streamSelection.clear();
  },text);
  await dialog.waitFor();
  assert.equal(await p.evaluate(()=>rillPrepareClose(1,7)),0,'a clean file can still own the only copy of input');
  assert.ok(await p.evaluate(()=>{
    switchDocument('open');
    return !switching&&!document.body.inert&&!outbox.some(m=>m.op==='open');
  }));
  assert.equal(await dialog.locator('textarea').inputValue(),text);
  await dialog.getByRole('button',{name:'关闭',exact:true}).click();
  await dialog.waitFor({state:'detached'});
  assert.equal(await p.evaluate(()=>rillPrepareClose(2,7)),1);
  await p.evaluate(()=>rillResumeClose(2));
});
console.log('Recovered text keeps its document until explicitly dismissed on desktop and Web');
