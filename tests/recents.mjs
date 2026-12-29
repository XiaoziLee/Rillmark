import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.outbox=[];window.ipc={postMessage:t=>outbox.push(JSON.parse(t))}});
  await p.reload();await q('body[data-ready]').waitFor();
  const send=o=>p.evaluate(m=>rillNative(m),o);
  const last=()=>p.evaluate(()=>outbox.filter(x=>x.op!=='draft'&&x.op!=='painted').at(-1));
  const rows=[{key:'a',name:'章节.md',parent:'甲',folder:false},
              {key:'b',name:'章节.md',parent:'乙',folder:false},
              {key:'c',name:'<img src=x>',parent:'书',folder:true}];
  const result=(paused=false)=>send({type:'recents',rows,paused});
  const list=q('#recent-documents'),names=q('.recent-name');
  await f.fill('保留的编辑');
  await q('#recent-open').click();
  assert.equal((await last()).action,'list');await result();
  assert.equal(await list.locator('img').count(),0);
  assert.match(await names.nth(1).innerText(),/乙/);
  await list.getByText('固定',{exact:true}).click();
  assert.deepEqual(await last(),{op:'recents',action:'pin',key:'c'});
  rows[2].pinned=true;await result();
  await q('#recent-pause').click();assert.equal((await last()).action,'pause');
  await result(true);assert.equal(await q('#recent-pause').textContent(),'恢复记录');
  await q('#recent-clear').click();
  assert.equal((await last()).action,'pause');await q('#recent-clear').click();
  assert.equal((await last()).action,'clear');
  await result();await names.nth(1).click();
  assert.deepEqual(await last(),{op:'openRecent',key:'b',folder:false});
  await send({type:'cancelled'});assert.equal(await f.inputValue(),'保留的编辑');
  await send({type:'menu',command:'recents'});await result();
  await names.last().click();
  assert.deepEqual(await last(),{op:'openRecent',key:'c',folder:true});
  await send({type:'folder',root:true,name:'译稿',key:'f0',entries:[]});
  assert.equal(await q('#workspace-name').innerText(),'译稿');
  assert.equal(await f.inputValue(),'保留的编辑');
  assert.equal(await p.evaluate(()=>outbox.some(c=>c.op==='chooseFolder')),false);
  assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
},{width:520,height:508})
