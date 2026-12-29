import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.outbox=[];window.ipc={postMessage:t=>outbox.push(JSON.parse(t))}});
  await p.reload();await q('body[data-ready]').waitFor();
  const reply=info=>p.evaluate(x=>rillNative(x),info);
  const last=op=>p.evaluate(op=>outbox.filter(o=>o.op===op).at(-1),op);
  const choose=text=>q('#folder-actions').getByRole('button',{name:text,exact:true}).click();
  await p.evaluate(()=>document.addEventListener('copy',e=>window.copied=e.clipboardData.getData('text/plain')));
  await f.fill('留在正文');await q('#workspace').click();
  await reply({type:'folder',name:'工作',root:true,key:'r',entries:[{key:'a',name:'新 1.md',folder:false}]});
  const context=()=>q('.workspace-file').click({button:'right'});
  await context();await choose('复制完整路径…');
  const {key,id}=await last('entryPath');assert.equal(key,'a');
  await k.press('Escape');
  await q('#workspace-add').click();await choose('复制完整路径…');
  const root=await last('entryPath');assert.equal(root.key,'r');
  await reply({type:'entryPath',id,path:'旧项目'});
  assert.doesNotMatch(await q('#folder-actions').innerText(),/旧项目/);
  const path='/目录/插图 & 讲义';
  await reply({type:'entryPath',id:root.id,path});
  await choose('复制');assert.equal(await p.evaluate(()=>window.copied),path);
  await context();await choose('复制完整路径…');
  await reply({type:'entryPath',id:(await last('entryPath')).id,message:'项目已移走'});
  assert.match(await q('#folder-actions').innerText(),/移走/);
  await k.press('Escape');
  await context();await q('#entry-reveal').click();
  assert.equal((await last('revealEntry')).key,'a');
  assert.equal(await q('#folder-actions[open]').count(),0);
  await reply({type:'revealError'});
  assert.match(await q('#toast').innerText(),/文件管理器/);
  assert.equal(await f.inputValue(),'留在正文');
});

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    Object.defineProperty(navigator,'platform',{value:localStorage.getItem('platform')});
    window.outbox=[];
    window.ipc={postMessage:t=>outbox.push(JSON.parse(t))};
  });
  for(const [platform,label] of [
    ['Linux aarch64','在文件管理器中显示'],
    ['MacIntel','在 Finder 中显示'],
    ['Win32','在文件资源管理器中显示'],
  ]){
    await p.evaluate(os=>localStorage.setItem('platform',os),platform);
    await p.reload();await q('body[data-ready]').waitFor();
    await f.fill('保留未保存内容');await q('#workspace').click();
    await p.evaluate(()=>rillNative({type:'folder',name:'目录',root:true,key:'root',entries:[
      {key:'key-42',name:"报告 ?#%'.md",folder:false}
    ]}));
    await q('.workspace-file').click({button:'right'});
    assert.equal(await q('#entry-reveal').innerText(),label);
    await q('#entry-reveal').click();
    const requests=await p.evaluate(()=>outbox.filter(msg=>msg.op==='revealEntry'));
    assert.deepEqual(requests,[{op:'revealEntry',key:'key-42'}]);
    assert.equal(await f.inputValue(),'保留未保存内容');
  }
});
