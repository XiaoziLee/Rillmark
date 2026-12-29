import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async (page, keyboard, field, query) => {
  const markdown = [
    '# 🦀 清单', '',
    '~~~txt', '- [ ] 保持原样', '~~~', '',
    '- [X] 父项 **甲**  ', '  - [ ] 子项 🪴', '- 普通文字 [ ]', '',
    '> 1. [ ] 引用', '> 2. [x] 第二项', '',
    '结尾', '',
    '- [ ]', ''
  ].join('\n');
  const choose = page.waitForEvent('filechooser');
  await query('#open').click();
  await (await choose).setFiles({
    name: '任务.md', mimeType: 'text/markdown',
    buffer: Buffer.from('\ufeff' + markdown.replaceAll('\n', '\r\n'))
  });
  const boxes = query('#paper input[type=checkbox]');
  await boxes.first().waitFor();
  const checks = () => boxes.evaluateAll(els => els.map(el => el.checked));
  assert.deepEqual(await checks(), [true, false, false, true, false]);
  assert.equal(await boxes.first().getAttribute('aria-label'), '父项 甲');
  assert.equal(await boxes.nth(1).getAttribute('aria-label'), '子项 🪴');
  await boxes.nth(1).click();
  assert.equal(await field.count(), 0);
  assert.ok(await boxes.nth(1).evaluate(el => document.activeElement === el));
  assert.deepEqual(await checks(), [true, true, false, true, false]);
  await keyboard.press('Space');
  assert.deepEqual(await checks(), [true, false, false, true, false]);
  await boxes.nth(0).click();
  await boxes.nth(2).click();
  await boxes.last().click();
  assert.deepEqual(await checks(), [false, false, true, true, true]);
  const changed = markdown.replace('[X] 父项', '[ ] 父项')
                          .replace('[ ] 引用', '[x] 引用')
                          .replace(/- \[ \]\n$/, '- [x]\n');
  assert.equal(await page.evaluate(() => serialized()), '\ufeff' + changed.replaceAll('\n', '\r\n'));
  await query('#source').click();
  assert.equal(await field.inputValue(), changed);
});
await test(async (page, keyboard, field, query) => {
  await field.fill('原题\n\n- [ ] 测试');
  await keyboard.press('Escape');
  await query('#paper p').first().click();
  await field.fill('修改后的标题🧪');
  await page.getByRole('checkbox', {name: '测试'}).click();
  await query('#source').click();
  assert.equal(await field.inputValue(), '修改后的标题🧪\n\n- [x] 测试');
});
console.log('Task list pointer and keyboard toggles preserve neighboring Markdown, BOM and CRLF');

await test(async(p,k,f,q)=>{
  const original='- [ ] 买纸🧾\n- [X] 付款\n- [ ] 收货';
  await f.fill(original);
  const toggle=()=>q('#headings').selectOption('toggleTasks');
  await f.evaluate(el=>el.setSelectionRange(6,el.value.lastIndexOf('-')));
  await toggle();
  assert.equal(await f.inputValue(),'- [x] 买纸🧾\n- [ ] 付款\n- [ ] 收货');
  await k.press('Control+z');assert.equal(await f.inputValue(),original);
  await k.press('Escape');
  await q('#paper input[type=checkbox]').first().click();
  await toggle();
  assert.equal(await f.inputValue(),original);
  await k.press('Escape');
  assert.deepEqual(await q('#paper input[type=checkbox]').evaluateAll(all=>all.map(el=>el.checked)),[false,true,false]);
});

await test(async(p,k,f,q)=>{
  const original='- [ ] 同名\n- [ ] 同名\n  - [ ] 同名';
  await f.fill(original);await k.press('Escape');
  const boxes=q('#paper input[type=checkbox]');
  await boxes.last().focus();
  await p.evaluate(()=>executeEditorCommand('toggleTasks'));
  assert.equal(await f.inputValue(),'- [ ] 同名\n- [ ] 同名\n  - [x] 同名');
  await k.press('Control+z');
  assert.equal(await p.evaluate(()=>state.text),original);
  if(await f.count())await k.press('Escape');
  await boxes.first().focus();await p.evaluate(()=>executeEditorCommand('toggleTasks'));
  assert.equal(await f.inputValue(),'- [x] 同名\n- [ ] 同名\n  - [ ] 同名');
});
