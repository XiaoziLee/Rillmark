import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.clock.install();
  await p.addInitScript(()=>{
    window.requests=[];
    window.ipc={postMessage:msg=>requests.push(JSON.parse(msg))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const reply=info=>p.evaluate(info=>rillNative(info),info);
  const messages=()=>p.evaluate(()=>requests.filter(x=>x.op==='versions'));
  const task=async action=>{
    const last=(await messages()).at(-1);
    assert.equal(last.action,action);
    return last;
  };
  const copy=q('#version-copy'),restore=q('#version-restore');
  const note=()=>q('#versions output').textContent();
  const initial=()=>p.evaluate(()=>({
    documentId,dirty,readonly:state.readOnly,large:state.large,text:state.text,caret:state.caret,
    original:fileInfo.original,saved:state.saved,page:fileInfo.page,patches:[...pageEdits],
    range:active?.field&&[...selection(),active.field.selectionDirection]
  }));
  const small='\ufeff原稿\r\n第二行\r第三行\n';
  const rows=[{id:'18446744073709551614',at:1700000000000,size:100*1024*1024},
    {id:'2',at:1700000000001,size:Buffer.byteLength(small)}];
  const open=async()=>{
    await reply({type:'menu',command:'versions'});
    await reply({type:'versions',id:(await task('list')).id,rows});
    assert.ok(await copy.isDisabled());
  };
  const select=async index=>{
    await q('#versions nav button').nth(index).click();
    assert.ok(await copy.isDisabled());
    const {id,revision}=await task('read');
    await reply({type:'versions',id,revision,text:index?small:'标题\n'+'x'.repeat(65000),
      size:rows[index].size,partial:index===0});
    assert.ok(await copy.isEnabled());
  };
  const requestCopy=async(documentId,index)=>{
    await copy.click();
    const job=await task('copy');
    const revision=rows[index].id;
    assert.deepEqual(job,{op:'versions',action:'copy',id:job.id,documentId,revision});
    assert.ok(await copy.isDisabled());
    assert.ok(await restore.isDisabled());
    return {type:'versions',id:job.id,revision};
  };
  await reply({type:'opened',name:'长稿.md',documentId:8,large:true,page:0,offset:0,next:65536,
    size:rows[0].size,text:'正文\n\n'.repeat(8192)});
  await k.press('Control+Home');await f.fill('还没保存！');
  await f.evaluate(el=>{el.setSelectionRange(1,4,'backward');markCaret()});
  const draft=await initial();
  assert.ok(draft.large&&draft.dirty);
  assert.deepEqual(draft.range,[1,4,'backward']);
  await open();await select(0);
  const slow=await requestCopy(8,0);
  await p.clock.fastForward(31000);
  await reply({...slow,revision:'2',copied:true});
  await reply({...slow,revision:undefined,copied:true});
  await reply({...slow,documentId:9,copied:true});
  await reply({...slow,id:slow.id-1,cancelled:true});
  assert.match(await note(),/后台/);
  assert.ok(await copy.isDisabled());
  assert.ok(await q('#version-clear').isDisabled());
  await reply({...slow,cancelled:true});
  assert.match(await note(),/取消/);
  assert.ok(await copy.isEnabled());
  const retry=await requestCopy(8,0);
  await reply({...slow,copied:true});
  assert.ok(await copy.isDisabled());
  await reply({type:'versions',id:retry.id,message:'同名文件已存在，<b>未覆盖</b>'});
  assert.match(await note(),/同名文件/);
  assert.equal(await q('#versions b').count(),0);
  await reply({...await requestCopy(8,0),copied:true,directoryWarning:true});
  assert.match(await note(),/保留原件.*检查副本/);
  assert.match(await q('#version-detail').textContent(),/仅预览.*64 KiB/);
  assert.ok(await restore.isDisabled());
  await select(1);
  await reply({...await requestCopy(8,1),copied:true});
  assert.match(await note(),/已另存/);
  assert.ok(await restore.isDisabled());
  await k.press('Escape');
  assert.deepEqual(await initial(),draft);

  // The editor has normalized line breaks. Only the native id identifies
  // the complete original with its BOM, CR and CRLF.
  await reply({type:'opened',name:'同正文.md',documentId:9,text:'原稿\n第二行\n第三行\n'});
  await open();await select(1);
  assert.match(await q('#version-detail').textContent(),/正文相同/);
  assert.ok(await restore.isDisabled());
  await p.evaluate(()=>{
    const post=window.ipc.postMessage;
    window.ipc.postMessage=raw=>{
      if(JSON.parse(raw).action!=='copy')return post(raw);
      window.ipc.postMessage=post;
      throw Error('bridge unavailable');
    };
  });
  await copy.click();
  assert.match(await note(),/重试/);
  assert.ok(await copy.isEnabled());
  const first=await requestCopy(9,1);
  await reply({...first,copied:true});
  await k.press('Escape');
  await q('#view').click();await q('#readonly-mode').click();
  const locked=await initial();assert.ok(locked.readonly);
  await open();await select(0);
  assert.ok(await q('#versions').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await reply({...await requestCopy(9,0),copied:true});
  assert.ok(await restore.isDisabled());
  assert.deepEqual(await initial(),locked);
  const late=await requestCopy(9,0);
  await reply({type:'opened',name:'下一篇.md',documentId:10,text:'下一篇'});
  assert.equal(await q('#versions').count(),0);
  await open();await select(1);
  assert.ok(await restore.isEnabled());
  const active=await requestCopy(10,1);
  await reply({...late,copied:true});
  assert.ok(await copy.isDisabled());
  await reply({...active,copied:true});
  assert.ok(await restore.isEnabled());
  await k.press('Escape');
  assert.equal((await initial()).text,'下一篇');
  await q('#view').click();await q('#readonly-mode').click();
  await open();await select(1);
  assert.match(await q('#version-detail').textContent(),/只读/);
  await reply({...await requestCopy(10,1),copied:true});
  assert.ok(await restore.isDisabled());
  await k.press('Escape');
  assert.equal((await initial()).text,'下一篇');
  assert.ok(await p.evaluate(()=>!requests.some(x=>['save','saveAs','savePages'].includes(x.op))));
},{width:360,height:510});
