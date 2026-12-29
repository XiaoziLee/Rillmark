import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const lead='---\nprivate: 隐藏字段\n---\n\n[toc]\n\n# 开头\n\n[去同名](#同名-1) [外部](https://invalid.example/)\n\n'+
  '### 同名\n\n~~~md\n# 代码标题\n~~~\n\n[不存在](#假标题)\n\n';
const head='|左|右|\n|---|---|\n';
const asset='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';
const source=lead+head+'|甲|[末](#同名-1)|\n'.repeat(7400)+'\n'+'a'.repeat(2200000)+
  '\n\n## **同名**\n\n![图]('+asset+')\n\n[toc]\n\n最后一章\n===\n\n[返回](#开头)\n';
await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(12000);
  const pick=p.waitForEvent('filechooser');
  await q('#open').click();
  await (await pick).setFiles({name:'随笔.md',mimeType:'text/markdown',buffer:Buffer.from(source)});
  await q('#paper.continuous').waitFor();
  await q('#view').click();await q('#numbering-tree').click();await k.press('Escape');
  const settings=q('#stream-outline-settings');
  const begin=async()=>{await q('#export').click();await q('#export-stream-outline').click();await settings.waitFor()};
  await begin();await k.press('Escape');await settings.waitFor({state:'detached'});
  assert.equal(await p.evaluate(()=>pageBusy),false);
  // Cancel after the reader has started, before the second pass opens the header.
  await begin();
  await p.evaluate(()=>{
    const store=flow.store,read=store.fetch;
    store.fetch=async function(...args){
      store.fetch=read;
      const progress=document.querySelector('#stream-export-progress');
      window.progressText=progress.querySelector('output').textContent;
      progress.querySelector('button').click();
      return read.apply(this,args);
    };
  });
  await settings.locator('[type=submit]').click();
  await p.waitForFunction(()=>window.progressText&&!pageBusy);
  assert.match(await p.evaluate(()=>progressText),/读取标题/);
  assert.match(await q('#toast').textContent(),/取消/);
  await begin();
  await settings.locator('input').check();
  const pending=p.waitForEvent('download',{timeout:40000});
  await settings.locator('button[type=submit]').click();
  await q('#stream-source-continue').click({timeout:30000});
  const html=await readFile(await (await pending).path(),'utf8');
  assert.equal((html.match(/href="#rm-section-3"/g)||[]).length,7404);
  assert.ok(!/data-heading|invalid\.example|隐藏字段|<script\b|data-path=/.test(html));
  assert.ok(html.includes(asset));
  const reader=await p.context().browser().newPage();
  try{
    // Remove the 7,400 inspected body rows only for the layout check.
    await reader.setContent(html.replace(/<tbody>[\s\S]*?<\/tbody>/,'<tbody></tbody>'));
    const labels=['1 开头','1.1 同名','1.2 同名','2 最后一章'];
    const captions=async selector=>(await reader.locator(selector).allTextContents()).map(t=>t.replace(/\s/g,' '));
    assert.deepEqual(await captions('#rm-outline a'),labels);
    assert.deepEqual(await captions('.doc-toc a'),labels.concat(labels));
    assert.deepEqual(await captions('article>:is(h1,h2,h3)'),labels);
    assert.equal(await reader.getByText('不存在',{exact:true}).getAttribute('href'),null);
    const dest=reader.locator('h2#rm-section-3');
    await reader.getByText('去同名').click();
    assert.ok(await dest.evaluate(h=>h.matches(':target')));
    assert.ok(await reader.evaluate(()=>Array.from(document.links).every(a=>document.getElementById(a.hash.slice(1)))));
  }finally{await reader.close()}
  assert.equal(await p.evaluate(()=>pageEdits.size),0);
  const guarded=await p.evaluate(async()=>{
    const outline=streamExportOutline('off',{});
    const h={kind:'heading',html:'<h1>甲</h1>'};
    outline.collect(h);
    const errors=[];
    try{outline.project('',{kind:'heading',html:'<h1>乙</h1>'})}catch(e){errors.push(e.message)}
    const truncated=streamExportOutline('off',{});
    truncated.collect(h);
    try{truncated.finish()}catch(e){errors.push(e.message)}
    return errors;
  });
  assert.equal(guarded.length,2);
  assert.ok(guarded.every(t=>t.includes('标题发生变化')));
});
