import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.outbox=[];window.ipc={postMessage:t=>outbox.push(JSON.parse(t))}});
  await p.reload();await q('body[data-ready]').waitFor();
  await q('#workspace').click();
  const send=o=>p.evaluate(m=>rillNative(m),o);
  await send({type:'folder',root:true,name:'文稿',key:'root',entries:[
    {name:'A',key:'a',folder:true},{name:'B',key:'b',folder:true},{name:'Z.md',key:'z',folder:false}
  ]});
  const mode=q('#workspace-modes button');
  const rows=()=>q('.workspace-file').evaluateAll(items=>items.map(i=>i.title).join('|'));
  await mode.last().click();
  for(const key of ['a','b']){
    await p.waitForFunction(key=>outbox.some(c=>c.op==='listFolder'&&c.key===key),key);
    await send({type:'folder',root:false,key,entries:[{name:'2.md',key:key+1,folder:false}]});
  }
  await p.waitForFunction(()=>document.querySelectorAll('.folder-section').length===3);
  assert.equal(await rows(),'Z.md|A/2.md|B/2.md');
  await q('[aria-label="文章按目录分组"]').click();
  assert.equal(await rows(),'A/2.md|B/2.md|Z.md');
  assert.deepEqual(await q('.workspace-file small').allTextContents(),['A','B','文稿']);
  await q('#workspace-filter').fill('B/2');
  assert.equal(await rows(),'B/2.md');
  await k.press('Escape');await mode.first().click();
  assert.equal(await rows(),'Z.md');
  assert.ok(await p.evaluate(()=>!outbox.some(c=>/Entry/.test(c.op))));
  await mode.last().click();
  await q('#workspace-filter').focus();await k.press('ArrowDown');await k.press('Enter');
  assert.ok(await p.evaluate(()=>outbox.some(c=>c.op==='openEntry'&&c.key==='a1')));
})
