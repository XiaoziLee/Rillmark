import {test} from './browser.mjs';
import assert from 'node:assert/strict';

// Browser requests contain keys and one-use receipts only. Real GIO
// integration lives in the disposable guest test, never the user's trash.
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    Object.defineProperty(navigator,'platform',{value:'Linux aarch64'});
    window.outgoing=[];
    window.ipc={postMessage:raw=>{
      const msg=JSON.parse(raw);
      outgoing.push(msg);
      if(msg.op==='image'){
        const url=document.createElement('canvas').toDataURL();
        queueMicrotask(()=>rillNative({type:'image',path:msg.path,base:msg.base,url}));
      }
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const last=op=>p.evaluate(op=>outgoing.filter(r=>r.op===op).at(-1),op);
  const reply=info=>p.evaluate(value=>rillNative(value),info);
  const respond=async(op,result)=>reply({
    type:op==='movePicture'?'pictureMoved':'entryCreated',id:(await last(op)).id,...result
  });
  const file={name:'稿 100%.md',key:'token-file',folder:false};
  const dir={name:'归档',key:'token-dir',folder:true};
  const root={type:'folder',name:'资料',key:'root',root:true,entries:[file,dir],trash:'linux'};
  const actions=q('#folder-actions');
  const menu=()=>q('#workspace-add').click();
  const undo=q('#entry-undo');
  await f.fill('未保存的正文');
  await q('#workspace').click();await reply(root);
  await q('.workspace-folder').click({button:'right'});await q('#entry-trash').click();
  await respond('trashEntry',{trashed:true,undo:93});
  assert.equal(await q('.workspace-folder').count(),0);
  await menu();assert.match(await undo.innerText(),/撤销移入废纸篓.*归档/);await undo.click();
  assert.deepEqual(await last('trashEntry'),{op:'trashEntry',id:2,key:'token-dir',undo:93});
  await respond('trashEntry',{message:'原位置已存在同名项目，未覆盖'});
  assert.match(await actions.locator('small').innerText(),/未覆盖/);
  assert.equal(await q('.workspace-folder').count(),0);
  await undo.click();await respond('trashEntry',{entry:{...dir,key:'restored-dir'}});
  assert.equal(await q('.workspace-folder').evaluate(n=>n.workspaceEntry.key),'restored-dir');
  await menu();assert.equal(await undo.count(),0);
  await actions.getByText('新建文稿…').click();
  await q('#entry-name').fill('新稿.md');await q('#entry-submit').click();
  const entry={key:'created',folder:false,name:'新稿.md'};
  await respond('createEntry',{entry,createdUndo:81});
  await menu();await undo.click();assert.equal((await last('trashEntry')).created,81);
  await respond('trashEntry',{trashed:true,undo:82});
  await menu();await undo.click();assert.equal((await last('trashEntry')).undo,82);
  await respond('trashEntry',{entry:{...entry,key:'restored-file'}});
  assert.equal(await q('.workspace-file').count(),2);
  await q('.workspace-file').first().click({button:'right'});await q('#entry-trash').click();
  await respond('trashEntry',{trashed:true,undo:null});
  await menu();assert.equal(await undo.count(),0);await k.press('Escape');
  assert.equal(await f.inputValue(),'未保存的正文');

  const text='![本地](图.png) 正文';
  await reply({type:'opened',name:'甲.md',text,size:text.length,documentId:3});
  await q('#paper img').first().click({button:'right'});
  await q('#picture-menu').getByText('将原图移入废纸篓…').click();
  await q('#picture-recycle [type=submit]').click();
  await respond('movePicture',{trashed:true,token:77});
  const body=()=>p.evaluate(()=>state.text);
  assert.equal(await body(),' 正文');
  await k.press('Control+z');
  const restored=await last('movePicture');
  assert.equal(restored.action,'restore');assert.equal(restored.token,77);
  assert.equal(restored.source,undefined);assert.equal(await body(),' 正文');
  await respond('movePicture',{token:77});assert.equal(await body(),text);
  await k.press('Control+Shift+z');assert.equal((await last('movePicture')).action,'retrash');
  await respond('movePicture',{trashed:true,token:77});assert.equal(await body(),' 正文');
});
