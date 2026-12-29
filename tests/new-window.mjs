import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.outbox=[];window.ipc={postMessage:t=>outbox.push(JSON.parse(t))}});
  await p.reload();await q('body[data-ready]').waitFor();
  await f.fill('保留草稿');
  await k.press('Control+Shift+n');
  await q('#new').click({modifiers:['Shift']});
  await p.evaluate(()=>rillNative({type:'menu',command:'new-window'}));
  await q('#workspace').click();
  await p.evaluate(()=>rillNative({type:'folder',root:true,name:'文稿',key:'r',entries:[
    {name:'原件.md',folder:false,key:'opaque'}
  ]}));
  const item=q('.workspace-file');
  await item.click({modifiers:['Shift']});
  await item.press('Shift+Enter');
  assert.deepEqual(await p.evaluate(()=>outbox.filter(c=>c.op==='newWindow').map(c=>c.key??null)),[null,null,null,'opaque','opaque']);
  assert.equal(await p.evaluate(()=>outbox.filter(c=>['new','openEntry'].includes(c.op)).length),0);
  assert.equal(await f.inputValue(),'保留草稿');
  await p.evaluate(()=>rillNative({type:'windowError'}));
  assert.match(await q('#toast').innerText(),/无法新建窗口/);
  await k.press('Control+z');assert.equal(await f.inputValue(),'');
})
