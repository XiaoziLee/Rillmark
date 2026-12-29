import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.messages=[];window.ipc={postMessage:s=>messages.push(JSON.parse(s))}});
  await p.reload();await q('body[data-ready]').waitFor();
  const send=o=>p.evaluate(m=>rillNative(m),o);
  await f.fill('之前的修改');
  await q('#open').click();
  await send({type:'openingFile',id:31});
  await send({type:'openingFile',id:32});
  await q('#opening-file button').click();
  assert.deepEqual(await p.evaluate(()=>messages.filter(x=>x.op==='cancelOpen')),[{op:'cancelOpen',id:32}]);
  await send({type:'cancelled'});
  assert.equal(await q('#opening-file').count(),0);
  assert.equal(await f.inputValue(),'之前的修改');
  assert.equal(await p.evaluate(()=>document.body.inert),false);
  await send({type:'openingFile',id:33});
  await q('#opening-file button').waitFor();await k.press('Escape');
  assert.equal(await p.evaluate(()=>messages.find(x=>x.op==='cancelOpen'&&x.id===33)?.id),33);
  await send({type:'cancelled'});
  await send({type:'openingFile',id:34});
  await send({type:'opened',name:'测试.md',text:'# 下一篇',documentId:1});
  await q('h1').waitFor();
  assert.equal(await q('h1').textContent(),'下一篇');
  assert.equal(await p.evaluate(()=>document.body.inert),false);
})
