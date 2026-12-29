import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.outbox=[];
    window.ipc={postMessage:text=>outbox.push(JSON.parse(text))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const reply=info=>p.evaluate(info=>rillNative(info),info);
  const sent=op=>p.evaluate(op=>outbox.filter(m=>m.op===op),op);
  const quick=async()=>{
    await k.press('Control+Shift+o');
    await reply({type:'recents',rows:[]});
    assert.ok(await q('#quick-open').evaluate(el=>el.scrollWidth<=el.clientWidth));
  };
  const file={type:'opened',name:'篇 <img src=x>.md',documentId:81,text:'',size:0};
  for(const other of [{size:undefined},{imported:true},{recovered:true}]){
    await reply({...file,...other});
    await quick();
    assert.ok(await q('#quick-parent').isHidden());
    await k.press('Escape');
  }
  await reply(file);
  await f.fill('保留编辑');
  await quick();
  assert.deepEqual(await sent('documentFolder'),[]);
  await q('#quick-parent').click();
  assert.deepEqual(await sent('documentFolder'),[{op:'documentFolder',documentId:81}]);
  assert.deepEqual(await sent('chooseFolder'),[]);
  await reply({type:'folder',root:true,key:'r1',name:'手记',activeKey:'a1',entries:[
    {name:file.name,key:'a1',folder:false},{name:'其他.md',key:'b1',folder:false}
  ]});
  const current=q('#workspace-tree [aria-current]');
  assert.equal(await current.textContent(),file.name);
  assert.equal(await current.locator('img').count(),0);
  assert.equal(await f.inputValue(),'保留编辑');
  assert.ok(await p.evaluate(()=>dirty&&!switching&&fileInfo.entryKey==='a1'));
  await q('#workspace-close').click();
  await q('#recent-open').click();
  await reply({type:'recents',rows:[]});
  await q('#recent-parent').click();
  await reply({type:'folderError',retain:true,message:'当前文稿已切换'});
  assert.equal(await current.textContent(),file.name);
  assert.equal(await q('#workspace-name').innerText(),'手记');
  assert.equal(await f.inputValue(),'保留编辑');
  assert.equal(await q('#toast').innerText(),'当前文稿已切换');
  await q('#workspace-close').click();
  await reply({...file,documentId:82,size:undefined});
  await f.fill('首次保存');
  await k.press('Control+s');
  await reply({type:'saved',pathChanged:true,name:'副本.md'});
  await quick();
  await q('#quick-parent').click();
  assert.deepEqual((await sent('documentFolder')).at(-1),{op:'documentFolder',documentId:82});
  assert.deepEqual(await sent('openEntry'),[]);
},{width:356,height:740});
