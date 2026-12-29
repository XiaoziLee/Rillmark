import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    Object.defineProperty(navigator,'platform',{value:sessionStorage.platform||'MacIntel'});
    window.outbox=[];
    window.ipc={postMessage:raw=>outbox.push(JSON.parse(raw))};
  });
  const start=async()=>{
    await p.reload();await q('body[data-ready]').waitFor();
    await p.evaluate(()=>rillNative({type:'opened',name:'当前.md',documentId:42,text:'',size:0}));
    await f.fill('本窗口的未保存草稿');
    await q('#workspace').click();
    await p.evaluate(()=>rillNative({type:'folder',root:true,key:'r',name:'文稿',entries:[
      {key:'d',name:'选题',folder:true},{key:'sibling',name:'稿件.md',folder:false}
    ]}));
  };
  await start();
  const folder=q('.workspace-folder'),tab=q('#folder-actions[open] button').filter({hasText:'在新标签页打开'});
  const messages=()=>p.evaluate(()=>outbox.filter(m=>['newWindow','openEntry','new'].includes(m.op)));
  await folder.click({button:'right'});
  assert.equal(await tab.count(),0);
  await k.press('Escape');
  await folder.click();
  await p.evaluate(()=>rillNative({type:'folder',root:false,key:'d',entries:[
    {key:'opaque-42',name:'稿件.md',folder:false}
  ]}));
  const file=q('.workspace-file[title="选题/稿件.md"]');
  await file.click({modifiers:['Alt']});
  await file.press('Alt+Enter');
  await file.click({button:'right'});
  await tab.click();
  await file.press('Shift+F10');
  await tab.click();
  await file.press('Shift+Enter');
  await file.click({modifiers:['Shift']});
  const expected={op:'newWindow',documentId:42,key:'opaque-42'};
  assert.deepEqual(await messages(),[...Array(4).fill({...expected,tab:true}),expected,expected]);
  await file.dispatchEvent('keydown',{key:'Enter',altKey:true,repeat:true});
  await file.dispatchEvent('keydown',{key:'Enter',altKey:true,isComposing:true});
  assert.equal((await messages()).length,6);
  await file.click({button:'right'});
  await p.evaluate(()=>workspaceCatalog.root().entries=[]);
  await tab.click();
  assert.equal((await messages()).length,6);
  assert.match(await q('#toast').innerText(),/目录已变化/);
  assert.equal(await f.inputValue(),'本窗口的未保存草稿');
  await p.evaluate(()=>{sessionStorage.platform='Win32'});
  await start();
  await q('.workspace-file').click({button:'right'});
  assert.equal(await tab.count(),0);
  await q('#folder-actions[open] button').filter({hasText:'在新窗口打开'}).click();
  assert.deepEqual(await messages(),[{...expected,key:'sibling'}]);
});
