import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.notes=[];
    window.ipc={postMessage:raw=>notes.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const reply=info=>p.evaluate(info=>rillNative(info),info);
  const notice=q('#draft-notice-directory');
  const saved={type:'saved',name:'<b>小稿</b>.md',directoryWarning:true};
  await f.fill('写入');
  await q('#save').click();await f.fill('写入后续');
  await reply(saved);
  assert.ok(await p.evaluate(()=>state.saved==='写入'&&dirty&&state.text==='写入后续'&&!pendingSave));
  assert.ok(await notice.isVisible());assert.match(await notice.innerText(),/<b>小稿<\/b>.*目录同步/);
  assert.equal(await notice.locator('b').count(),0);
  await reply({type:'draftNotice',reason:'cleanup',message:'旧草稿未删除'});
  assert.equal(await q('#draft-notice p').count(),2);
  await q('#draft-notice button').click();
  await q('#save').click();
  await reply({...saved,directoryWarning:false});
  assert.equal(await notice.count(),0);
  assert.ok(await p.evaluate(()=>!dirty&&state.saved==='写入后续'));
  const raw=text=>'\ufeff'+text+'\r\n\r\n'+'正文\n\n'.repeat(7000);
  const base={type:'opened',name:'大文稿.md',size:65536*43,page:0,offset:0,next:65536,
    large:true,liveSave:true,text:raw('开始'),documentId:7};
  await reply(base);
  await k.press('Control+Home');await f.fill('快照');await q('#save').click();
  const id=await p.evaluate(()=>notes.find(m=>m.op==='liveSavePages').id);
  await f.fill('接着写');
  await reply({type:'liveSave',status:'prepared',documentId:7,id});
  await reply({...base,saved:true,directoryWarning:true,documentId:8,text:raw('快照'),versionWarning:true,
    live:{id,documentId:7,positions:[{from:0,page:0,offset:0}],
      patches:[{page:0,offset:0,next:65536,original:raw('快照'),text:raw('接着写')}]}});
  assert.match(await notice.innerText(),/大文稿.*核对文件/);
  assert.match(await q('#draft-notice-versions').innerText(),/大文稿.*历史版本/);
  assert.equal(await q('#draft-notice p').count(),2);
  assert.ok(await p.evaluate(()=>dirty&&!pendingSave&&!pageBusy&&pageEdits.get(0).text.includes('接着写')));
  await q('#save-as').click();
  const patch=await p.evaluate(()=>notes.find(m=>m.op==='savePages').patches[0]);
  assert.equal(patch.original,raw('快照'));assert.equal(patch.text,raw('接着写'));
  await reply({type:'opened',documentId:9,saved:true,pathChanged:true,name:'另存.md',size:12,text:'接着写\r\n'});
  assert.ok(await p.evaluate(()=>!dirty&&!pendingSave));
  await q('#draft-notice button').click();
  assert.equal(await notice.count(),0);
  await q('#paper p').first().click();
  await f.fill('最后一次');
  await q('#save').click();
  await reply({type:'saved',name:'小稿.md',versionWarning:true});
  assert.match(await q('#draft-notice-versions').innerText(),/小稿.*历史版本/);
  assert.equal(await notice.count(),0);
  assert.ok(await p.evaluate(()=>!dirty&&state.saved.trimEnd()==='最后一次'&&!pendingSave));
  console.log('Directory warning keeps installed bytes, delayed input and the next save intact');
});
