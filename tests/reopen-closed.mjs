import assert from 'node:assert/strict';
import {test} from './browser.mjs';

async function desktopPage(p){
  await p.addInitScript(()=>{
    window.outbox=[];
    window.ipc={postMessage:raw=>outbox.push(JSON.parse(raw))};
  });
  await p.reload();
  await p.waitForSelector('body[data-ready]');
  return {
    reply:info=>p.evaluate(info=>rillNative(info),info),
    sent:op=>p.evaluate(op=>outbox.filter(m=>m.op===op),op)
  };
}

await test(async(p,k,f,q)=>{
  const {reply,sent}=await desktopPage(p);
  await reply({type:'opened',documentId:8,name:'保留.md',size:0,text:''});
  await f.fill('原稿🙂不应丢失');
  await f.evaluate(el=>el.setSelectionRange(2,4,'backward'));
  await k.press('Control+Shift+t');
  assert.deepEqual(await sent('reopenClosed'),[{op:'reopenClosed',documentId:8}]);
  await k.press('Control+Shift+t');
  assert.equal((await sent('reopenClosed')).length,1);
  await reply({type:'cancelled'});
  assert.equal(await f.inputValue(),'原稿🙂不应丢失');
  assert.deepEqual(await f.evaluate(el=>[document.activeElement===el,el.selectionStart,el.selectionEnd,el.selectionDirection]),[true,2,4,'backward']);
  await reply({type:'menu',command:'reopen-closed'});
  await reply({type:'error',message:'文件已移动'});
  assert.match(await q('#toast').innerText(),/已移动/);
  assert.ok(await p.evaluate(()=>dirty&&!switching&&!document.body.inert));
  assert.equal((await sent('reopenClosed')).length,2);
  const recent=async canReopen=>{
    await q('#recent-open').click();
    await reply({type:'recents',rows:[],canReopen,paused:!canReopen});
  };
  await recent(false);
  assert.ok(await q('#recent-reopen').isDisabled());
  await k.press('Escape');
  await recent(true);
  assert.ok(await q('#recent-documents').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await q('#recent-reopen').click();
  assert.equal((await sent('reopenClosed')).length,3);
  await reply({type:'opened',documentId:9,name:'上一份.md',size:6,text:'旧文',reopened:true});
  assert.deepEqual(await p.evaluate(()=>[state.text,state.name,dirty,switching]),['旧文','上一份.md',false,false]);
  await k.press('Meta+Shift+t');
  assert.equal((await sent('reopenClosed')).at(-1).documentId,9);
  await reply({type:'cancelled'});
},{width:360,height:700});

await test(async(p,k,f,q)=>{
  assert.equal(await q('#recent-open').count(),0);
  assert.equal(await p.evaluate(()=>document.body.dispatchEvent(new KeyboardEvent('keydown',{
    key:'T',code:'KeyT',ctrlKey:true,shiftKey:true,cancelable:true,bubbles:true
  }))),true);
});
