// No system Shell is invoked. Simulate a Windows host with IPC receipts.
import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async (p,k,f,q)=>{
  await p.addInitScript(()=>{
    Object.defineProperty(navigator,'platform',{value:'Win32'});
    window.requests=[];
    window.ipc={postMessage:raw=>{
      const msg=JSON.parse(raw);
      if(['trashEntry','movePicture'].includes(msg.op))requests.push(msg);
      if(msg.op==='image'){
        const url=document.createElement('canvas').toDataURL();
        queueMicrotask(()=>rillNative({type:'image',path:msg.path,base:msg.base,url}));
      }
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const reply=info=>p.evaluate(i=>rillNative(i),info);
  const last=()=>p.evaluate(()=>requests.at(-1));
  const answer=async info=>{
    const {op,id}=await last();
    await reply({type:op==='trashEntry'?'entryCreated':'pictureMoved',id,...info});
  };
  const source='![原图](图.png) 和 ![副本](图.png)\n\n`![示例](图.png)`';
  const text=()=>p.evaluate(()=>state.text);
  await reply({type:'opened',name:'打开的.md',text:source,size:source.length,documentId:3});
  await q('#workspace').click();
  await reply({type:'folder',name:'资料',key:'root',root:true,trash:'windows',entries:[
    {name:'子目录',key:'dir',folder:true},{name:'笔记.md',key:'file',folder:false}
  ]});
  await q('.workspace-folder').first().click({button:'right'});
  await q('#folder-actions').waitFor();
  assert.equal(await q('#entry-trash').count(),0);
  await k.press('Escape');
  const remove=async()=>{
    await q('.workspace-file').first().click({button:'right'});
    assert.equal(await q('#entry-trash').innerText(),'移入回收站…');
    await q('#entry-trash').click();
  };
  await remove();assert.deepEqual(await last(),{op:'trashEntry',id:1,key:'file',documentId:3});
  await answer({cancelled:true});
  assert.equal(await q('.workspace-file').count(),1);
  await remove();await answer({message:'仅支持本地普通文件'});
  assert.match(await q('#folder-actions small').textContent(),/本地普通/);
  assert.equal(await q('.workspace-file').count(),1);
  await q('#entry-trash').click();await answer({trashed:true,undo:null});
  assert.equal(await q('.workspace-file').count(),0);
  assert.match(await q('#toast').textContent(),/Windows 回收站/);
  await q('#workspace-add').click();
  assert.equal(await q('#entry-undo').count(),0);
  await k.press('Escape');assert.equal(await text(),source);

  const open=async()=>{
    await q('#paper img').first().click({button:'right'});
    await q('#picture-menu').getByText('将原图移入回收站…').click();
  };
  const submit=q('#picture-recycle [type=submit]');
  await open();
  assert.match(await q('#picture-recycle small').textContent(),/2 处.*撤销只会还原文字.*Windows 回收站/);
  assert.equal(await p.evaluate(()=>document.activeElement.textContent),'取消');
  await k.press('Enter');assert.equal((await last()).op,'trashEntry');
  await open();await submit.click();
  assert.equal((await last()).action,'trash');assert.equal((await last()).source,'图.png');
  await answer({cancelled:true});assert.equal(await text(),source);
  await open();await submit.click();await answer({message:'请检查 Rillmark-Recovery-123'});
  assert.equal(await text(),source);
  assert.match(await q('#toast').textContent(),/Rillmark-Recovery-123/);
  await open();await submit.click();await answer({trashed:true,token:null});
  assert.equal(await text(),' 和 \n\n`![示例](图.png)`');
  const count=await p.evaluate(()=>requests.length);
  await k.press('Control+z');assert.equal(await text(),source);
  assert.equal(await p.evaluate(()=>requests.length),count);
  assert.match(await q('#toast').textContent(),/仅更新文字.*回收站/);
});
