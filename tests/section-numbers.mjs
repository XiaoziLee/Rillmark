import {test} from './browser.mjs';
import assert from 'node:assert/strict';

const mode=async(q,k,name)=>{
  await q('#view').click();await q('#numbering-'+name).click();await k.press('Escape');
};
const rows=loc=>loc.evaluateAll(els=>els.map(n=>n.dataset.section));
await test(async(p,k,f,q)=>{
  const source='[toc]\n\n# 章\n\n### 同名\n\n#### 子项\n\n## 同名\n\n段落\n\n章\n===\n\n> # 引用\n\n###### 末尾';
  await p.evaluate(text=>loadFile({name:'标题.md',text}),source);
  const headings=q('#paper .block.heading > :is(h1,h2,h3,h4,h5,h6)'),toc=q('#paper .doc-toc button');
  assert.equal(await headings.first().evaluate(n=>getComputedStyle(n,'::before').content),'none');
  await mode(q,k,'tree');
  const tree=['1','1.1','1.1.1','1.2','2','2.1'];
  assert.deepEqual(await rows(headings),tree);assert.deepEqual(await rows(toc),tree);
  assert.match(await headings.nth(2).evaluate(n=>getComputedStyle(n,'::before').content),/1\.1\.1/);
  await q('#outline').click();
  const titles=q('#outline-panel .outline-title');
  assert.deepEqual(await rows(titles),tree);
  await q('#outline-panel input').fill('同名');
  assert.deepEqual(await rows(titles),['1.1','1.2']);
  await k.press('Escape');
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[source,false]);
  await q('#paper .paragraph p').filter({hasText:'段落'}).click();
  await f.fill('# 新章');
  assert.deepEqual(await rows(toc),['1','1.1','1.1.1','1.2','2','3','3.1']);
  assert.deepEqual(await rows(headings),['1','1.1','1.1.1','1.2','3','3.1']);
  await f.evaluate(n=>{window.chosen=n;n.setSelectionRange(2,4,'backward')});
  await mode(q,k,'linear');
  assert.deepEqual(await f.evaluate(n=>[chosen===n,n.selectionDirection,n.selectionStart,n.selectionEnd]),[true,'backward',2,4]);
  // Gecko and WebKit serialize attr() and the suffix as separate strings.
  const prefix=await headings.last().evaluate(n=>getComputedStyle(n,'::before').content);
  assert.equal(prefix.replace(/"\s+"/g,''),'"7.\u00a0"');
  await k.press('Control+z');assert.equal(await p.evaluate(()=>serialized()),source);
  await p.reload();await q('body[data-ready]').waitFor();
  assert.equal(await p.evaluate(()=>document.documentElement.dataset.numbering),'linear');
});

await test(async(p,k,f,q)=>{
  await p.evaluate(async()=>webOpen(new File(['# 起点\r\n\r\n## 内容\r\n\r\n'+('section\r\n\r\n').repeat(200000)+'# 结尾\r\n\r\n### 子节\r\n'],'长稿.md')));
  const heading=q('#paper h1').filter({hasText:'起点'});
  await heading.waitFor();
  await mode(q,k,'tree');
  await p.waitForFunction(()=>document.querySelector('#paper h1')?.dataset.section==='1');
  await p.evaluate(async()=>{
    const page=flow.store.total-1;
    await flow.jump({page,offset:fileInfo.size%65536-10},undefined,false);
  });
  await p.waitForFunction(()=>document.querySelector('#paper h3')?.dataset.section==='2.1');
  assert.equal(await q('#paper h1').last().getAttribute('data-section'),'2');
  assert.ok(await p.evaluate(()=>!dirty&&!pageEdits.size));
  await mode(q,k,'off');
  assert.equal(await q('#paper h3').evaluate(n=>getComputedStyle(n,'::before').content),'none');
});
