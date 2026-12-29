import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async p=>{
  const labels=await p.evaluate(()=>{
    const article=document.createElement('article');
    article.innerHTML=call({op:'render',text:'[甲](https://example.org/doc) [乙](https://example.org/next "说明") [丙](private.md) [丁](notes.md "标题")'})[0].html;
    stripDocumentPaths(article);
    return [...article.querySelectorAll('a')].map(n=>[n.textContent,n.getAttribute('title'),Object.keys(n.dataset)]);
  });
  assert.deepEqual(labels,[['甲',null,[]],['乙','说明',[]],['丙',null,[]],['丁','标题',[]]]);
});
