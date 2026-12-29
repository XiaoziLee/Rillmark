import {test} from './browser.mjs';
import assert from 'node:assert/strict';

// The OS confirmation and both platform transports are mocked. These
// operations have no path to a real workspace, Finder or GIO process.
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.requests=[];
    window.ipc={postMessage:raw=>requests.push(JSON.parse(raw))};
  });
  await p.reload();
  await q('body[data-ready]').waitFor();
  const reply=info=>p.evaluate(info=>rillNative(info),info);
  const file={name:'文稿.md',key:'a',folder:false};
  const root={type:'folder',name:'资料',key:'root',root:true,entries:[file]};
  const menu=async()=>{
    await q('.workspace-file').first().click({button:'right'});
    await q('#folder-actions').waitFor();
  };
  const last=()=>p.evaluate(()=>requests.filter(r=>r.op==='trashEntry').at(-1));
  const answer=async msg=>reply({type:'entryCreated',id:(await last()).id,...msg});
  await f.fill('独立正文');
  await q('#workspace').click();await reply({...root,trash:'macos'});
  await menu();await q('#entry-trash').click();
  assert.deepEqual(await last(),{id:1,op:'trashEntry',key:'a'});
  await answer({cancelled:true});
  assert.equal(await q('.workspace-file').count(),1);
  await menu();await q('#entry-trash').click();
  await answer({message:'请先切换到其他文稿'});
  assert.match(await q('#folder-actions small').innerText(),/切换/);
  await q('#entry-trash').click();
  await answer({trashed:true,undo:8});
  assert.equal(await q('.workspace-file').count(),0);
  await q('#workspace-add').click();
  await q('#entry-undo').click();
  assert.deepEqual(await last(),{id:4,op:'trashEntry',key:'a',undo:8});
  await answer({message:'原位置已存在同名项目，未覆盖'});
  assert.match(await q('#folder-actions small').innerText(),/同名/);
  assert.equal(await q('.workspace-file').count(),0);
  await q('#entry-undo').click();
  await answer({entry:{...file,key:'restored'}});
  assert.equal(await q('.workspace-file').count(),1);
  assert.equal(await q('.workspace-file').evaluate(b=>b.workspaceEntry.key),'restored');
  assert.equal(await f.inputValue(),'独立正文');
  await q('#workspace-choose').click();await reply({...root,trash:'linux'});
  await menu();await q('#entry-trash').click();
  await answer({trashed:true,undo:null});
  await q('#workspace-add').click();
  assert.equal(await q('#entry-undo').count(),0);
  await k.press('Escape');
  await q('#workspace-choose').click();await reply({...root,trash:null});
  await menu();
  assert.equal(await q('#entry-trash').count(),0);
  assert.ok(await p.evaluate(()=>dirty));
});
