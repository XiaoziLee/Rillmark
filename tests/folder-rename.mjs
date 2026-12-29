import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.outbox=[];window.ipc={postMessage:s=>outbox.push(JSON.parse(s))}});
  await p.reload();await q('body[data-ready]').waitFor();
  const reply=info=>p.evaluate(i=>rillNative(i),info);
  const send=async (selector,name)=>{
    await q(selector).click({button:'right'});
    await q('#folder-actions button').filter({hasText:'重命名'}).click();
    await q('#entry-name').fill(name);await k.press('Enter');
    return p.evaluate(()=>outbox.at(-1));
  };
  const finish=(req,folder)=>reply({type:'entryCreated',id:req.id,activeName:folder?null:req.name,
      entry:{name:req.name,key:req.key,folder}});
  await q('#workspace').click();
  await reply({type:'folder',name:'文稿',root:true,key:'r',entries:[
    {key:'dir',folder:true,name:'第一章',entries:[{key:'a',folder:false,name:'旧名.txt'}]}
  ]});
  await q('.workspace-folder').click();await q('.workspace-file').click();
  await reply({type:'opened',entryKey:'a',text:'正文',name:'旧名.txt',documentId:9});
  const req=await send('.workspace-file','已存在');
  assert.deepEqual([req.op,req.key,req.name,req.documentId],['relocateEntry','a','已存在.txt',9]);
  await reply({type:'entryCreated',id:req.id,message:'名称已存在'});
  assert.equal(await q('.workspace-file').innerText(),'旧名.txt');
  await q('#entry-name').fill('新名');await k.press('Enter');
  const next=await p.evaluate(()=>outbox.at(-1));
  await finish(next,false);
  await q('.workspace-file[title="第一章/新名.txt"][aria-current]').waitFor();
  assert.equal(await q('#name').innerText(),'新名.txt');
  const dir=await send('.workspace-folder','重排');await finish(dir,true);
  await q('.workspace-file[title="重排/新名.txt"][aria-current]').waitFor();
  assert.deepEqual(await p.evaluate(()=>[state.name,state.text,dirty]),['新名.txt','正文',false]);
  assert.equal(await p.evaluate(()=>outbox.filter(m=>m.op==='openEntry').length),1);
});
