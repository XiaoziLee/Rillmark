import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await k.insertText('上篇');
  await f.selectText();
  await p.waitForFunction(()=>document.querySelector('#count').textContent==='选中 2 字');
  const counts=await p.evaluate(()=>{
    function read(text){
      loadFile({name:'统计.md',text});
      return document.querySelector('#count').textContent;
    }
    return [read('# 标题\n\n**中文** and Rust'), read('a '.repeat(6000)),read('终章'),read(''),read('**普通话**')];
  });
  assert.deepEqual(counts,['6 字','正在统计…','2 字','0 字','3 字']);
  await p.waitForTimeout(240);
  assert.equal(await q('#count').textContent(),'3 字');
  await q('#count').click();
  assert.match(await q('#stats-summary').textContent(),/^字数 3\n7 个源码字符/);
});
console.log('Immediate first word count, pending longer text and cancelled stale counts OK');
