import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.requests=[];
    window.ipc={postMessage:raw=>requests.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const raw=s=>'\ufeff'+s+'\r\n\r\n'+'正文\n\n'.repeat(7000);
  const base={type:'opened',name:'长稿.md',size:65536*43,page:0,offset:0,next:65536,
    large:true,liveSave:true,text:raw('开始'),documentId:7};
  const reply=info=>p.evaluate(info=>rillNative(info),info);
  const messages=op=>p.evaluate(op=>requests.filter(m=>m.op===op),op);
  const toggle=async()=>{await q('#view').click();await q('#readonly-mode').click()};
  async function locked(text,modified){
    assert.equal(await q('#view').textContent(),'只读');
    assert.ok(await p.evaluate(()=>state.readOnly&&!pageBusy&&!active&&!pendingSave));
    assert.equal(await p.evaluate(()=>dirty),modified);
    assert.equal(await q('#paper textarea').count(),0);
    await q('#paper p').first().click();
    await k.insertText('不能插入');await k.press('Delete');
    assert.equal(await p.evaluate(()=>state.text.slice(0,2)),text);
  }
  await reply(base);await k.press('Control+Home');
  await f.fill('快照');await q('#save').click();
  const {id}= (await messages('liveSavePages'))[0];
  await f.fill('后续');
  await toggle();
  await reply({type:'liveSave',status:'prepared',documentId:7,id});
  assert.equal((await messages('finishLiveSave')).length,1);
  await reply({...base,saved:true,documentId:8,text:raw('快照'),live:{id,documentId:7,
    positions:[{from:0,page:0,offset:0}],
    patches:[{page:0,offset:0,next:65536,original:raw('快照'),text:raw('后续')}]}});
  await locked('后续',true);
  await q('#save-as').click();
  const saves=await messages('savePages');
  assert.equal(saves.length,1);
  assert.equal(saves[0].patches[0].text,raw('后续'));
  await reply({type:'opened',documentId:9,saved:true,pathChanged:true,name:'短副本.md',size:13,text:'后续\r\n'});
  await locked('后续',false);
  await reply({type:'opened',documentId:10,reloaded:true,name:'短副本.md',size:14,text:'外部\r\n'});
  await locked('外部',false);
  await toggle();await q('#paper p').first().click();
  assert.equal(await f.inputValue(),'外部');
  await toggle();
  await reply({type:'opened',documentId:11,name:'短副本.md',size:14,text:'别稿\r\n'});
  assert.equal(await p.evaluate(()=>state.readOnly),false);
  await q('#paper p').first().click();assert.ok(await f.isEditable());
  console.log('Read-only survives background save, unsaved delta, save-as to a short file and reload, and clears on an unrelated open');
});
