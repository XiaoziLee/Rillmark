import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.messages=[];
    window.ipc={postMessage:raw=>messages.push(JSON.parse(raw))};
  });
  await p.reload();
  await q('body[data-ready]').waitFor();
  const reply=info=>p.evaluate(info=>rillNative(info),info);
  const last=op=>p.evaluate(op=>messages.filter(m=>m.op===op).at(-1),op);
  const status=()=>p.evaluate(()=>[pendingSave?.ticket??null,dirty,pageBusy,state.name]);
  const base={type:'opened',text:'',size:0,name:'正文.md',documentId:10,writeTickets:true};
  const save=q('#save'),as=q('#save-as');
  await reply(base);
  await f.fill('第一版');
  await save.click();
  const one=(await last('save')).writeTicket;
  assert.ok(Number.isSafeInteger(one)&&one>0);
  await f.fill('第一版和后续输入');
  for(const type of ['error','cancelled','staleDocument','saved']){
    await reply({type,name:'错误.md',message:'无关操作'});
    assert.deepEqual(await status(),[one,true,false,base.name]);
  }
  await reply({type:'saved',name:base.name,writeTicket:one});
  assert.deepEqual(await status(),[null,true,false,base.name]);
  assert.equal(await p.evaluate(()=>state.saved),'第一版');
  await as.click();
  const two=(await last('saveAs')).writeTicket;
  assert.ok(two>one);
  for(const type of ['error','cancelled','staleDocument','saved','opened']){
    await reply({...base,type,saved:true,name:'过期.md',writeTicket:one});
    assert.deepEqual(await status(),[two,true,false,base.name]);
  }
  await reply({type:'saved',name:'新稿.md',writeTicket:two});
  assert.deepEqual(await status(),[null,false,false,'新稿.md']);
  await reply({...base,saved:true,writeTicket:one});
  assert.equal(await f.inputValue(),'第一版和后续输入');
  const large={...base,text:'分页\n\n'+'x'.repeat(65528),size:42*65536,documentId:11,
    offset:0,page:0,next:65536,large:true,liveSave:false};
  await reply(large);
  await k.press('Control+Home');
  await f.fill('保留这一页');
  await save.click();
  const three=(await last('savePages')).writeTicket;
  assert.ok(three>two);
  await reply({type:'error',message:'另一个操作失败'});
  await reply({...large,saved:true});
  await reply({type:'cancelled',writeTicket:two});
  assert.deepEqual(await status(),[three,true,true,base.name]);
  await reply({type:'error',message:'磁盘空间不足',writeTicket:three});
  assert.deepEqual(await status(),[null,true,false,base.name]);
  assert.match(await save.getAttribute('aria-description'),/空间不足/);
  await save.click();
  const retry=await last('savePages');
  assert.ok(retry.writeTicket>three);
  assert.deepEqual(retry.patches,[{page:0,original:large.text,text:large.text.replace('分页','保留这一页')}]);
  await reply({...base,documentId:12,text:retry.patches[0].text,saved:true,writeTicket:retry.writeTicket});
  assert.deepEqual(await status(),[null,false,false,base.name]);
  await q('#paper p').first().click();
  await f.fill('取消另存');
  await as.click();
  await reply({type:'cancelled',writeTicket:(await last('saveAs')).writeTicket});
  assert.deepEqual(await status(),[null,true,false,base.name]);
  await reply({...base,writeTickets:false,documentId:13});
  await f.fill('旧宿主');
  await save.click();
  assert.equal((await last('save')).writeTicket,undefined);
  await reply({type:'saved',name:base.name});
  assert.equal(await p.evaluate(()=>dirty),false);
});
console.log('Only matching save replies change the clean snapshot, name, failure indicator or page lock');
