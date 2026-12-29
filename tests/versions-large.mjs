import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.clock.install();
  await p.addInitScript(()=>{
    window.requests=[];
    window.ipc={postMessage:s=>requests.push(JSON.parse(s))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const reply=info=>p.evaluate(info=>rillNative(info),info);
  const sent=()=>p.evaluate(()=>requests.filter(x=>x.op==='versions'));
  const job=async action=>{
    const last=(await sent()).at(-1);
    assert.equal(last.action,action);
    return {type:'versions',id:last.id,revision:last.revision};
  };
  const open=()=>reply({type:'menu',command:'versions'});
  const rows=[{id:'9007199254740993',at:1700000000000,size:100*1024*1024},
    {id:'2',at:1700000000001,size:3}];
  const select=async index=>{
    await q('#versions nav button').nth(index).click();
    const task=await job('read');
    assert.equal(task.revision,rows[index].id);
    return {...task,size:rows[index].size};
  };
  const unchanged=()=>p.evaluate(()=>({text:state.text,dirty,large:state.large,edits:[...pageEdits]}));
  const blocked=async before=>{
    assert.ok(await q('#version-restore').isDisabled());
    await q('#version-restore').evaluate(b=>b.onclick());
    assert.deepEqual(await unchanged(),before);
    assert.ok(await q('#versions').isVisible());
  };
  await reply({type:'opened',documentId:7,name:'文稿.md',large:true,text:'正文\n\n'.repeat(8192),
    size:rows[0].size,page:0,offset:0,next:65536});
  await k.press('Control+Home');await f.fill('长稿的未保存修改');
  const before=await unchanged();
  assert.ok(before.large&&before.dirty);
  await open();
  await reply({...await job('list'),message:'卷暂时不可用'});
  await q('#version-retry').click();
  await reply({...await job('list'),rows});
  assert.match(await q('#versions small').textContent(),/整个文件.*磁盘空间.*12 份.*64 份/);
  for(const [selector,action] of [['#version-save','record'],['#version-enable','enable']]){
    await q(selector).click();
    const task=await job(action);
    await p.clock.fastForward(15000);
    assert.ok(await q(selector).isDisabled());
    assert.match(await q('#versions output').textContent(),/后台/);
    await reply({...task,rows,enabled:action==='enable'});
    assert.ok(await q(selector).isEnabled());
  }
  assert.equal(await q('#version-enable').getAttribute('aria-pressed'),'true');
  const pending=await select(0);
  await reply({...pending,revision:'2',text:'假',partial:false});
  assert.equal(await q('#versions pre').textContent(),'');
  const prefix='\ufeff预览\r\n<img src=x>'+('x'.repeat(64000));
  await reply({...pending,text:prefix,partial:true});
  assert.ok((await q('#versions pre').textContent()).startsWith('预览\n<img src=x>'));
  assert.equal(await q('#versions img').count(),0);
  assert.match(await q('#version-detail').textContent(),/仅预览.*64 KiB.*104857600/);
  assert.ok(await q('#versions').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await blocked(before);
  await reply({...await select(1),text:'甲',partial:false});
  assert.match(await q('#version-detail').textContent(),/长文稿/);
  await blocked(before);
  await k.press('Escape');
  // A previously large revision may belong to a now small document.
  await reply({type:'opened',documentId:8,name:'已缩短.md',text:'小稿'});
  const small=await unchanged();
  await open();await reply({...await job('list'),rows});
  await reply({...await select(0),text:prefix,partial:true});
  await blocked(small);
  await reply({...await select(1),text:'x',partial:false}); // Wrong raw byte length.
  await blocked(small);
  await reply({...await select(1),text:'甲',partial:true});
  await blocked(small);
  await k.press('Escape');
  for(const flags of [{recovered:true},{imported:true}]){
    await reply({type:'opened',documentId:9,name:'草稿.md',text:'草稿',...flags});
    await open();assert.equal(await q('#versions').count(),0);
  }
  await reply({type:'opened',documentId:10,name:'写入中.md',text:'正在保存'});
  await q('#save').click();
  assert.ok(await p.evaluate(()=>!!pendingSave));
  await open();assert.equal(await q('#versions').count(),0);
},{width:360,height:510});
