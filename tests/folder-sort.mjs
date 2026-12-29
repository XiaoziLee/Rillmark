import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.outbox=[];window.ipc={postMessage:t=>outbox.push(JSON.parse(t))}});
  const open=async()=>{
    await p.reload();await q('body[data-ready]').waitFor();await q('#workspace').click();
    await p.evaluate(()=>rillNative({type:'folder',root:true,key:'root',name:'书籍',entries:[
      {name:'Z',key:'z',folder:true},
      {name:'A2.md',key:'a',folder:false,modified:10000,created:40000},
      {name:'A10.md',key:'b',folder:false,modified:20000,created:30000},
      {name:'A3.md',key:'c',folder:false,modified:30000,created:null}
    ]}));
  };
  await open();
  const order=()=>q('#workspace-tree button').evaluateAll(rows=>rows.map(r=>r.title).join('|'));
  const select=q('#workspace-order select');
  assert.equal(await order(),'Z|A2.md|A3.md|A10.md');
  await select.selectOption('name');assert.equal(await order(),'Z|A10.md|A2.md|A3.md');
  await q('#workspace-order [aria-label="文件夹优先"]').click();
  assert.equal(await order(),'A10.md|A2.md|A3.md|Z');
  await select.selectOption('modified');
  assert.equal(await order(),'A3.md|A10.md|A2.md|Z');
  await select.selectOption('created');
  assert.equal(await order(),'A2.md|A10.md|A3.md|Z');
  await q('#workspace-order [aria-label="降序"]').click();
  assert.equal(await order(),'A10.md|A2.md|A3.md|Z');
  await open();
  assert.equal(await order(),'A10.md|A2.md|A3.md|Z');
  assert.equal(await q('[title="A3.md"] small').textContent(),'日期未知');
  assert.equal(await p.evaluate(()=>outbox.filter(x=>/Entry|Window|Index/.test(x.op)).length),0);
})
