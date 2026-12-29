import { test } from './browser.mjs';
import assert from 'node:assert/strict';

await test(async (page, keys, field, q) => {
  const source = [
    '[TOC]', '', '# **标题** 🧪', '', '## 同名', '', '~~~md', '[toc]', '# 示例', '~~~', '',
    '> [toc]', '> # 引用', '', '- [toc]', '', '段落 [toc] 文本', '',
    '正文\n\n'.repeat(35), '#### 同名', '', '副题 <b>文本</b>', '---', '',
    '正文\n\n'.repeat(25), '[toc]'
  ].join('\n');
  await field.fill(source);
  await keys.press('Escape');
  const tocs = q('.doc-toc');
  const items = tocs.first().locator('button');
  assert.equal(await tocs.count(), 2);
  assert.deepEqual(await items.allTextContents(), ['标题 🧪','同名','同名','副题 <b>文本</b>']);
  assert.deepEqual(await items.evaluateAll(els => els.map(el => el.dataset.level)), ['1','2','4','2']);
  assert.equal(await tocs.locator('strong, b, a, img').count(), 0);
  assert.ok((await items.nth(2).boundingBox()).x > (await items.nth(1).boundingBox()).x);
  await items.nth(2).click();
  assert.ok(await q('h4').evaluate(el => el.parentElement === document.activeElement));
  const {y} = await q('h4').boundingBox();
  assert.ok(y >= 46 && y < 160);
  await tocs.last().locator('button').first().click();
  assert.ok(await q('.heading > h1').evaluate(el => el.parentElement === document.activeElement));
  await q('#source').click();
  assert.equal(await field.inputValue(), source);
  assert.equal(await tocs.count(), 0);
});

await test(async (page, keys, field, q) => {
  await keys.insertText('[toc]');
  await keys.press('Enter');
  assert.match(await q('.doc-toc').textContent(), /添加标题/);
  await keys.insertText('# 第一个标题');
  assert.equal(await q('.doc-toc button').textContent(), '第一个标题');
  await keys.press('Escape');
  assert.equal(await q('.doc-toc button').textContent(), '第一个标题');
  await q('#source').click();
  assert.equal(await field.inputValue(), '[toc]\n\n# 第一个标题');
});
await test(async (page, keys, field, q) => {
  const source = '[toc]\n\n## 旧标题\n\n## 同名\n\n[toc]';
  await field.fill(source);
  await keys.press('Escape');
  await q('.heading > h2').first().click();
  await field.fill('普通段落');
  const items = q('.doc-toc').first().locator('button');
  assert.deepEqual(await items.allTextContents(), ['同名']);
  await field.fill('### 新标题🦀\n\n#### 同名');
  assert.deepEqual(await items.allTextContents(), ['新标题🦀', '同名', '同名']);
  assert.ok(await field.evaluate(el => el === document.activeElement));
  await q('.doc-toc').last().locator('button').nth(1).click();
  assert.ok(await q('h4').evaluate(el => el.parentElement === document.activeElement));
  await q('#source').click();
  assert.equal(await field.inputValue(), source.replace('## 旧标题', '### 新标题🦀\n\n#### 同名'));
});
await test(async (page, keys, field, q) => {
  const source = '---\ntitle: 试验\n---\n\n# 标题\n\n文字';
  await field.fill(source);
  await keys.press('Escape');
  await q('#insert-toc').click();
  assert.equal(await q('.doc-toc button').textContent(), '标题');
  await q('#source').click();
  assert.equal(await field.inputValue(), source.replace('# 标题','[toc]\n\n# 标题'));
  await keys.press('Control+z');
  assert.equal(await field.inputValue(), source);
  await field.selectText();
  await q('#insert-toc').click();
  assert.equal(await field.inputValue(), source + '\n\n[toc]');
});
await test(async (page, keys, field, q) => {
  const original = '[toc]\r\n\r\n# **开头**\r\n\r\n~~~\r\n# 示例\r\n~~~\r\n\r\n' +
    '长段内容。'.repeat(150000) + '\r\n\r\n### 结尾 🧪\r\n\r\n末段';
  await page.evaluate(() => {
    const slice = File.prototype.slice;
    window.tocBytes = [];
    File.prototype.slice = function(from,...args) {
      window.tocBytes.push(from);
      return slice.call(this,from,...args);
    };
  });
  const pick = page.waitForEvent('filechooser');
  await q('#open').click();
  await (await pick).setFiles({name:'大文档目录.md', mimeType:'text/markdown',buffer:Buffer.from(original)});
  const toc = q('.doc-toc');
  const expand = page.getByRole('button',{name:'展开文档目录'});
  await expand.waitFor();
  const links = toc.locator('.toc-targets button');
  assert.equal(await links.count(),0);
  assert.ok(await page.evaluate(()=>Math.max(...window.tocBytes) < 1024*1024));
  await expand.click();
  await links.nth(1).waitFor();
  assert.deepEqual(await links.allTextContents(),['开头','结尾 🧪']);
  await links.last().click();
  await q('.heading:focus h3').waitFor();
  await q('.heading:focus h3').click();
  await field.fill('## 末章已改');
  await keys.press('Control+Home');
  await page.waitForFunction(()=>document.querySelector('#paper textarea:focus')?.value.startsWith('[toc]'));
  await keys.press('Escape');
  await expand.click();
  await links.nth(1).waitFor();
  assert.deepEqual(await links.allTextContents(),['开头','末章已改']);
  await page.getByRole('button',{name:'收起文档目录'}).click();
  assert.equal(await links.count(),0);
  const download=page.waitForEvent('download');
  await q('#save').click();
  const chunks=[];
  for await(const chunk of await (await download).createReadStream())chunks.push(chunk);
  assert.ok(Buffer.concat(chunks).equals(Buffer.from(original.replace('### 结尾 🧪','## 末章已改'))));
});
await test(async (page, keys, field, q) => {
  const source = '# 内存文档\n\n' + '普通段落\n\n'.repeat(3600) + '## 尾部\n';
  const pick = page.waitForEvent('filechooser');
  await q('#open').click();
  await (await pick).setFiles({name:'密集文稿.md',mimeType:'text/markdown',buffer:Buffer.from(source)});
  await q('#paper.continuous').waitFor();
  await q('#insert-toc').click();
  await page.getByRole('button',{name:'展开文档目录'}).click();
  const links = q('.doc-toc .toc-targets button');
  await links.nth(1).waitFor();
  assert.deepEqual(await links.allTextContents(),['内存文档','尾部']);
  await links.last().click();
  await q('.heading:focus h2').waitFor();
  await q('#source').click();
  assert.equal(await field.inputValue(),'[toc]\n\n'+source);
});
await test(async (page, keys, field, q) => {
  const original = '\uFEFF# 开始\r\n\r\n' + '正文'.repeat(360000);
  const pick = page.waitForEvent('filechooser');
  await q('#open').click();
  await (await pick).setFiles({name:'插入目录.md',mimeType:'text/markdown',buffer:Buffer.from(original)});
  await q('#paper.continuous').waitFor();
  await q('#insert-toc').click();
  await page.getByRole('button',{name:'展开文档目录'}).waitFor();
  const download=page.waitForEvent('download');
  await q('#save').click();
  const chunks=[];
  for await(const chunk of await (await download).createReadStream())chunks.push(chunk);
  assert.ok(Buffer.concat(chunks).equals(Buffer.from(original.replace('# 开始','[toc]\r\n\r\n# 开始'))));
});
console.log('TOC insertion, lazy full-document navigation, renames and byte fidelity OK');
