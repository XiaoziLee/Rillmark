import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await p.evaluate(async()=>{
    let release;
    const bytes=new Promise(resolve=>{release=resolve});
    const a=webOpen({name:'first.md',size:3,arrayBuffer:()=>bytes});
    await webOpen(new File(['# 新文档'],'second.md'));
    release(new TextEncoder().encode('旧').buffer);
    await a;
  });
  assert.equal(await q('#name').innerText(),'second.md');
  assert.equal(await q('#paper h1').innerText(),'新文档');
  await p.evaluate(async()=>{
    let release;
    const bytes=new Promise(resolve=>{release=resolve});
    const stale=webOpen({name:'旧.md',size:3,arrayBuffer:()=>bytes});
    await newFile();
    release(new TextEncoder().encode('旧').buffer);
    await stale;
  });
  assert.equal(await f.inputValue(),'');
});
console.log('Delayed Web reads never replace a later open or new document OK');
