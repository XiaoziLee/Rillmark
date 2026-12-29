// Simulate Windows IPC only. No user files or Recycle Bin are accessed.
import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    Object.defineProperty(navigator,'platform',{value:'Win32'});
    window.requests=[];
    window.ipc={postMessage:raw=>{
      const msg=JSON.parse(raw);
      requests.push(msg);
      if(msg.op==='image'){
        const url=document.createElement('canvas').toDataURL();
        queueMicrotask(()=>rillNative({type:'image',path:msg.path,base:msg.base,url}));
      }
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const last=op=>p.evaluate(op=>requests.filter(msg=>msg.op===op).at(-1),op);
  const reply=info=>p.evaluate(info=>rillNative(info),info);
  const answer=async(op,info)=>reply({
    type:op==='movePicture'?'pictureMoved':'entryCreated',id:(await last(op)).id,...info
  });
  await f.fill('正在编辑');
  const file={name:'报告 12%.md',key:'old',folder:false};
  const dir={name:'汇报',key:'dir',folder:true};
  await q('#workspace').click();
  await reply({type:'folder',key:'root',name:'项目',trash:'windows',entries:[file,dir],root:true});
  await q('.workspace-file').click({button:'right'});await q('#entry-trash').click();
  await answer('trashEntry',{trashed:true,undo:98});
  assert.match(await q('#toast').textContent(),/回收站.*撤销/);
  const undo=q('#entry-undo'), menu=()=>q('#workspace-add').click();
  await menu();assert.match(await undo.innerText(),/撤销移入回收站.*报告 12%/);
  await undo.click();
  assert.deepEqual(await last('trashEntry'),{op:'trashEntry',id:2,key:'old',undo:98});
  await answer('trashEntry',{message:'原位置已存在同名项目，未覆盖'});
  assert.match(await q('#folder-actions small').innerText(),/未覆盖/);
  assert.equal(await q('.workspace-file').count(),0);
  await undo.click();await answer('trashEntry',{entry:{...file,key:'new'}});
  assert.equal(await q('.workspace-file').evaluate(n=>n.workspaceEntry.key),'new');
  assert.match(await q('#toast').textContent(),/从回收站恢复/);
  await menu();assert.equal(await undo.count(),0);
  await q('#folder-actions').getByText('新建文稿…').click();
  await q('#entry-name').fill('新稿.md');await q('#entry-submit').click();
  const entry={key:'created',folder:false,name:'新稿.md'};
  await answer('createEntry',{entry,createdUndo:70});
  await menu();await undo.click();assert.equal((await last('trashEntry')).created,70);
  await answer('trashEntry',{trashed:true,undo:71});
  await menu();await undo.click();
  assert.equal((await last('trashEntry')).undo,71);
  await answer('trashEntry',{entry:{...entry,key:'restored'}});
  assert.equal(await q('.workspace-file').count(),2);
  assert.equal(await f.inputValue(),'正在编辑');

  const text='![甲](图.png) 和 ![乙](图.png)',body=()=>p.evaluate(()=>state.text);
  await reply({type:'opened',name:'配图.md',text,size:text.length,documentId:5});
  await q('#paper img').first().click({button:'right'});
  await q('#picture-menu').getByText('将原图移入回收站…').click();
  await q('#picture-recycle [type=submit]').click();
  await answer('movePicture',{trashed:true,token:31});
  assert.equal(await body(),' 和 ');
  assert.match(await q('#toast').textContent(),/回收站.*可撤销/);
  await k.press('Control+z');
  const restore=await last('movePicture');
  assert.equal(restore.action,'restore');
  assert.equal(restore.token,31);assert.equal(restore.source,undefined);
  assert.equal(restore.data,undefined);
  await answer('movePicture',{message:'请检查同目录的「Rillmark-Recovery-123」及 Windows 回收站'});
  assert.match(await q('#picture-recovery span').textContent(),/Rillmark-Recovery-123/);
  await q('#picture-recovery').getByText('取消').click();
  assert.equal(await body(),' 和 ');
  await k.press('Control+z');await answer('movePicture',{token:31});
  assert.equal(await body(),text);
  await k.press('Control+Shift+z');
  const redo=await last('movePicture');
  assert.equal(redo.action,'retrash');assert.equal(redo.token,31);
  // A subsequent recycle may succeed without a verifiable item.
  await answer('movePicture',{trashed:true,token:null});
  assert.equal(await body(),' 和 ');
  assert.match(await q('#toast').textContent(),/仅能还原文字.*回收站/);
  await k.press('Control+z');
  assert.equal(await body(),text);
  assert.deepEqual(await last('movePicture'),redo);
});
