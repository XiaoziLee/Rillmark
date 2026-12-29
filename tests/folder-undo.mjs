import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.outbox=[];window.ipc={postMessage:s=>outbox.push(JSON.parse(s))}});
  await p.reload();await q('body[data-ready]').waitFor();
  const reply=i=>p.evaluate(i=>rillNative(i),i);
  const last=()=>p.evaluate(()=>outbox.filter(o=>o.op==='relocateEntry').at(-1));
  const done=async undo=>{
    const {id,key,name}=await last();
    await reply({type:'entryCreated',id,entry:{key,name,folder:false},undo});
  };
  await f.fill('文本撤销独立');
  await q('#workspace').click();
  await reply({type:'folder',name:'工作',root:true,key:'r',entries:[
    {name:'稿.txt',key:'note',folder:false},{name:'其他',key:'another',folder:true,entries:[]}
  ]});
  const item=q('.workspace-file'),add=q('#workspace-add');
  await item.dragTo(q('.workspace-folder'));await q('#entry-submit').click();await done(21);
  assert.equal(await item.getAttribute('title'),'其他/稿.txt');
  await add.click();await q('#entry-undo').click();
  const req=await last();assert.deepEqual([req.undo,req.destination,req.name],[21,'r','稿.txt']);
  await reply({type:'entryCreated',id:req.id,message:'名称已存在'});
  assert.match(await q('#folder-actions small').textContent(),/名称已存在/);
  assert.equal(await item.getAttribute('title'),'其他/稿.txt');
  await q('#entry-undo').click();await done(null);
  assert.equal(await item.getAttribute('title'),'稿.txt');
  await item.click({button:'right'});
  assert.equal(await q('#entry-undo').count(),0);
  await q('#folder-actions button').filter({hasText:'重命名…'}).click();
  await q('#entry-name').fill('题目.txt');await k.press('Enter');await done(23);
  assert.equal(await item.getAttribute('title'),'题目.txt');
  await add.click();await q('#entry-undo').click();await done(null);
  assert.equal(await item.getAttribute('title'),'稿.txt');
  assert.equal(await f.inputValue(),'文本撤销独立');
  await f.focus();await k.press('Control+z');
  assert.equal(await f.inputValue(),'');
});
