import { test } from './browser.mjs';
import assert from 'node:assert/strict';

await test(async (page, keyboard, field, query) => {
  const outline = query('#outline');
  const panel = query('#outline-panel');
  const items = panel.locator('.outline-title');
  await outline.click();
  assert.match(await panel.textContent(), /还没有标题/);
  await keyboard.press('Escape');
  assert.equal(await panel.count(), 0);
  assert.ok(await field.evaluate(el => el === document.activeElement));

  const middle = '内容\n\n'.repeat(26);
  const source = '# 🦀 **目录**\n\n~~~txt\n# 示例\n~~~\n\n> ## 引用\n\n## 同名\n\n' +
    middle + '#### 同名\n\n标题 <b>仅文字</b>\n---\n\n' + middle;
  await field.fill(source);
  await outline.click();
  assert.deepEqual(await items.allTextContents(), ['🦀 目录', '同名', '同名', '标题 <b>仅文字</b>']);
  assert.deepEqual(await items.evaluateAll(els => els.map(el => el.dataset.level)), ['1','2','4','2']);
  assert.equal(await panel.locator('b, strong, img, a').count(), 0);
  await keyboard.press('Escape');
  assert.equal(await field.inputValue(), source);
  assert.ok(await field.evaluate(el => el === document.activeElement));
  await outline.click();
  await items.nth(2).click();
  assert.equal(await panel.count(), 0);
  assert.ok(await query('h4').evaluate(el => el.parentElement === document.activeElement));
  const { y } = await query('h4').boundingBox();
  assert.ok(y >= 46 && y < 155, String(y));
  await outline.click();
  assert.equal(await items.nth(2).getAttribute('aria-current'), 'location');
  await query('#name').click();
  assert.equal(await panel.count(), 0);
  await query('#source').click();
  assert.equal(await field.inputValue(), source);
  assert.ok(await outline.isHidden());
  await query('#source').click();
  assert.ok(await outline.isVisible());
});

await test(async (page, keyboard, field, query) => {
  await field.fill('# 初稿\n\n## 旧标题\n\n正文');
  await keyboard.press('Escape');
  await query('#paper h2').click();
  await field.fill('### 刚改的标题');
  await query('#outline').click();
  const items = query('#outline-panel .outline-title');
  assert.deepEqual(await items.allTextContents(), ['初稿', '刚改的标题']);
  assert.equal(await items.last().getAttribute('data-level'), '3');
  await items.last().click();
  assert.equal(await query('#paper h3').textContent(), '刚改的标题');
  await query('#source').click();
  assert.equal(await field.inputValue(), '# 初稿\n\n### 刚改的标题\n\n正文');
});
await test(async (page, keyboard, field, query) => {
  await field.fill('# 标题\n\n## Code 示例\n\n### ![配图](missing.png)\n\n## CODE 示例\n\n正文');
  await keyboard.press('Escape');
  const panel = query('#outline-panel');
  const search = page.getByRole('searchbox', {name:'筛选标题'});
  await query('#outline').click();
  assert.deepEqual(await panel.locator('.outline-title').allTextContents(), ['标题','Code 示例','配图','CODE 示例']);
  assert.ok(await search.evaluate(el => document.activeElement === el));
  await search.fill('不存在');
  assert.ok(await panel.locator('[role=status]').isVisible());
  await keyboard.press('Enter');
  assert.ok(await panel.isVisible());
  await search.fill('  code ');
  assert.deepEqual(await panel.locator('.outline-title:visible').allTextContents(), ['Code 示例','CODE 示例']);
  await search.dispatchEvent('keydown', {key:'Enter', isComposing:true});
  assert.ok(await panel.isVisible());
  await keyboard.press('ArrowDown');
  await keyboard.press('ArrowDown');
  await keyboard.press('Enter');
  assert.ok(await query('h2').last().evaluate(el => el.parentElement === document.activeElement));
  await query('#outline').click();
  assert.equal(await search.inputValue(), '');
  const rect = await panel.boundingBox();
  assert.ok(rect.x >= 0 && rect.x + rect.width <= 360 && rect.y + rect.height <= 480);
  await search.fill('配图');
  await keyboard.press('Enter');
  assert.ok(await query('h3').evaluate(el => el.parentElement === document.activeElement));
}, {width:360, height:480});

await test(async (page, keyboard, field, query) => {
  await page.evaluate(() => {
    const slice = File.prototype.slice;
    window.slices = [];
    File.prototype.slice = function (from,...args) {
      window.slices.push(from);
      return slice.call(this,from,...args);
    };
  });
  const start = '\ufeff# **开篇** 🦀\r\n\r\n~~~~md\r\n# 示例\r\n~~~~\r\n\r\n';
  const align = 65536 - Buffer.byteLength(start + '\r\n\r\n## 跨');
  const source = start + 'a'.repeat(align) + '\r\n\r\n## 跨段标题\r\n\r\n' +
    '长段正文。'.repeat(150000) + '\r\n\r\n### 末章\r\n\r\n正文';
  const pick = page.waitForEvent('filechooser');
  await query('#open').click();
  await (await pick).setFiles({name:'大文稿.md', mimeType:'text/markdown', buffer: Buffer.from(source)});
  await query('.flow-run').first().waitFor();
  assert.ok(await query('#outline').isVisible());
  assert.ok(await page.evaluate(() => Math.max(...window.slices) < 1024*1024));
  await query('#outline').click();
  const items = query('#outline-panel .outline-title');
  await items.nth(2).waitFor();
  assert.deepEqual(await items.allTextContents(), ['开篇 🦀','跨段标题','末章']);
  await query('#outline-panel input').fill('末章');
  await keyboard.press('Enter');
  await query('.heading:focus h3').waitFor();
  assert.equal(await query('.heading:focus h3').textContent(),'末章');
  await query('.heading:focus h3').click();
  await field.fill('#### 修改后的末章');
  await query('#outline').click();
  await items.nth(2).waitFor();
  assert.equal(await items.last().textContent(),'修改后的末章');
  assert.equal(await items.last().getAttribute('data-level'),'4');
  await items.first().click();
  await query('.heading:focus h1').waitFor();
  await keyboard.press('Control+z');
  await page.waitForFunction(()=>!document.querySelector('#name').textContent.includes('•'));
  await query('#outline').click();
  await items.nth(2).waitFor();
  assert.equal(await items.last().textContent(),'末章');
  await keyboard.press('Escape');
  await query('#new').click();
  await field.waitFor();
  assert.ok(await query('#outline').isVisible());
});
await test(async (page, keyboard, field, query) => {
  const text = '# 第一节\n\n'+'普通文稿\n\n'.repeat(3600)+'第二节\n---\n';
  const pick = page.waitForEvent('filechooser');
  await query('#open').click();
  await (await pick).setFiles({name:'密集文稿.md', mimeType:'text/markdown', buffer: Buffer.from(text)});
  await query('#paper.continuous').waitFor();
  await query('#outline').click();
  const items = query('#outline-panel .outline-title');
  await items.nth(1).waitFor();
  assert.deepEqual(await items.allTextContents(),['第一节','第二节']);
  await items.last().click();
  await query('.heading:focus h2').waitFor();
  assert.equal(await query('.heading:focus h2').textContent(),'第二节');
});
await test(async (page, keyboard, field, query) => {
  await page.addInitScript(() => {
    window.requests = [];
    window.ipc = {postMessage: message => requests.push(JSON.parse(message))};
  });
  await page.reload();
  await page.waitForSelector('body[data-ready]');
  const reply = info => page.evaluate(info => rillNative(info), info);
  const reads = () => page.evaluate(() => requests.filter(r => r.op === 'readHeadings'));
  const info = {type:'opened',name:'大文.md',documentId:5,large:true,size:65536*500,
    text:'# 第一章\n\n' + '段落\n\n'.repeat(6000),page:0,offset:0,next:65536};
  await reply(info);
  assert.equal((await reads()).length,0);
  await query('#outline').click();
  const first = (await reads())[0];
  assert.deepEqual([first.documentId,first.first,first.count],[5,0,4]);
  await reply({type:'headingData',documentId:5,id:first.id,next:4,scanner:{},
    headings:[{page:0,offset:0,level:1,source:'第一章'}]});
  await query('#outline-panel .outline-title').first().waitFor();
  assert.match(await query('#outline-panel').textContent(),/第一章.*扫描标题/);
  await page.waitForFunction(() => requests.filter(r=>r.op==='readHeadings').length===2);
  const second = (await reads())[1];
  await keyboard.press('Escape');
  await reply({type:'headingData',documentId:5,id:second.id,next:132,scanner:{},headings:[]});
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
  assert.equal((await reads()).length,2);
  await query('#outline').click();
  const third = (await reads())[2];
  assert.equal(third.first,132);
  await reply({...info,documentId:6,name:'新文.md'});
  await reply({type:'headingData',id:third.id,documentId:5,next:260,
    headings:[{page:133,offset:0,level:2,source:'已切换的旧标题'}]});
  await query('#outline').click();
  const fresh = (await reads()).at(-1);
  assert.deepEqual([fresh.documentId,fresh.first],[6,0]);
  assert.doesNotMatch(await query('#outline-panel').textContent(),/已切换的旧标题/);
  await reply({type:'headingData',id:fresh.id,documentId:6,message:'文件已移动'});
  assert.match(await query('#outline-panel').textContent(),/文件已移动/);
});
console.log('Outline navigation, drafts, dense and large documents, incremental reads, pause and stale replies OK');
