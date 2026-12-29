import {test} from './browser.mjs';
import assert from 'node:assert/strict';

const fields=['bootstrap','module-bytes','module-request','script','script-end','module-ready',
  'editor-start','status','draw','hooks'];

await test(async(p,k,f,q)=>{
  assert.equal(await p.evaluate(()=>typeof window.__rillWebMs),'undefined');
  await p.addInitScript(()=>{
    window.receipts=[];
    window.ipc={postMessage(raw){
      const reply=JSON.parse(raw);
      if(reply.op==='painted')window.receipts.push(reply);
    }};
    if(location.hash==='#diagnostic')window.__rillWebMs=Object.create(null);
  });
  await p.reload();
  await p.waitForFunction(()=>window.receipts?.some(r=>!r.loaded));
  assert.equal(await p.evaluate(()=>'webMs' in receipts[0]),false);
  await p.evaluate(()=>{location.hash='diagnostic'});
  await p.reload();
  await p.waitForFunction(()=>window.receipts?.some(r=>!r.loaded));
  await p.evaluate(()=>rillNative({type:'opened',text:'只用于测试的正文',name:'测试.md',documentId:4,
    large:false,size:24,page:0,offset:0}));
  await p.waitForFunction(()=>receipts.some(r=>r.loaded));
  const [blank,loaded]=await p.evaluate(()=>receipts);
  assert.deepEqual(Object.keys(blank.webMs),fields);
  assert.deepEqual(blank.webMs,loaded.webMs);
  let last=0;
  for(const key of fields){
    assert.ok(Number.isFinite(blank.webMs[key])&&blank.webMs[key]>=last);
    last=blank.webMs[key];
  }
  assert.equal(loaded.name,'测试.md');
  assert.equal(await p.evaluate(()=>state.text),'只用于测试的正文');
  assert.ok(await q('body[data-ready]').count());
});
console.log('WebView startup times are ordered, scoped to diagnostics and complete before both frame receipts');
