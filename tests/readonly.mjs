import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

const toggle = async q => {
  await q('#view').click();
  await q('#readonly-mode').click();
};
const contents = page => page.evaluate(() => state.text);

await test(async (page,keys,field,q) => {
  const source = '# 标题\n\n- [ ] 任务\n\n|甲|乙|\n|---|---|\n|a|b|\n\n未保存草稿';
  await field.fill(source);
  await field.evaluate(f => f.setSelectionRange(f.value.length-2,f.value.length));
  await toggle(q);
  assert.ok(await q('#paper.readonly-mode').isVisible());
  assert.equal(await field.count(),0);
  assert.ok(await q('#tools').isHidden());
  assert.ok(await q('#source').isDisabled());
  const controls = q('#tools :is(button,select,input)');
  assert.ok(await controls.evaluateAll(els => els.length > 0 && els.every(el => el.disabled)));
  await controls.evaluateAll(els => els.forEach(el => el.click()));
  assert.ok(await page.evaluate(() => state.readOnly && !state.inline && !state.raw));
  assert.ok(await q('#paper input[type=checkbox]').isDisabled());
  await q('#paper input[type=checkbox]').evaluate(box => box.click());
  assert.ok(!await q('#paper input[type=checkbox]').isChecked());
  await q('#paper td').first().click();
  await q('#paper p').last().click();
  assert.equal(await q('#paper :is(textarea,input[type=text],.grid-editor)').count(),0);
  await keys.press('Control+a');
  const selection = await page.evaluate(() => getSelection().toString());
  assert.match(selection,/标题/);
  assert.match(selection,/未保存草稿/);
  assert.doesNotMatch(selection,/新建|视图|只读/);
  for (const shortcut of ['Control+/','Meta+/','Control+b','Meta+i','Control+k','Control+z',
    'Control+y','Meta+z','Meta+Shift+z','Backspace','Delete','F8','F9']) {
    await keys.press(shortcut);
    assert.equal(await contents(page),source);
  }
  await page.evaluate(() => {
    for (const inputType of ['historyUndo','historyRedo']) {
      paper.dispatchEvent(new InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType}));
    }
    format('insert','更改');
    insertBlock('新增',0);
    replaceRange(0,1,'改');
    replaceActive('丢弃');
    finish(true);
  });
  assert.ok(await page.evaluate(() => dirty && !state.raw && state.saved === '' && !active));
  assert.equal(await contents(page),source);
  const download = page.waitForEvent('download');
  await q('#export').click();
  await q('#export-html').click();
  assert.match(await readFile(await (await download).path(),'utf8'),/未保存草稿/);
  await q('#view').click();
  assert.ok(await q('#focus-mode').isDisabled());
  assert.equal(await page.evaluate(() => document.activeElement.id),'readonly-mode');
  await keys.press('Enter');
  assert.ok(await q('#source').isEnabled());
  assert.ok(await q('#tools').isVisible());
  assert.ok(await controls.evaluateAll(els => els.every(el => !el.disabled)));
  assert.equal(await field.inputValue(),'未保存草稿');
  assert.deepEqual(await field.evaluate(el => [el.selectionStart,el.selectionEnd]),[3,5]);
  await keys.insertText('文档');
  assert.equal(await contents(page),source.replace('草稿','文档'));
  await keys.press('Control+z');
  assert.equal(await contents(page),source);
  await toggle(q);
  await keys.press('Control+y');
  assert.equal(await contents(page),source);
  await toggle(q);
  await keys.press('Control+y');
  assert.equal(await contents(page),source.replace('草稿','文档'));
});

await test(async (page,keys,field,q) => {
  const source = '开头 🪐\n\n结尾 🪐';
  await field.fill(source);
  await toggle(q);
  await keys.press('Control+f');
  await q('#find-query').fill('🪐');
  assert.match(await q('#find-count').innerText(),/ \/ 2/);
  assert.ok(await q('#find-value').isHidden());
  assert.ok(await q('#find-panel button[aria-label="替换"]').isDisabled());
  assert.ok(await q('#find-panel button[aria-label="全部替换"]').isDisabled());
  await keys.press('Enter');
  assert.equal(await q('#find-count').innerText(),'2 / 2');
  assert.ok(await q('#raw').evaluate(f => f.readOnly));
  await field.focus();
  await keys.insertText('插入');
  await keys.press('Control+/');
  await keys.press('Control+b');
  await keys.press('Control+z');
  await page.evaluate(() => {
    updateSelection({op:'edit', action:'bold'});
    document.querySelector('#find-panel button[aria-label="全部替换"]').dispatchEvent(new Event('click'));
  });
  assert.equal(await field.inputValue(),source);
  await keys.press('Escape');
  assert.equal(await field.count(),0);
  assert.equal(await contents(page),source);
  await keys.press('Control+f');
  await toggle(q);
  assert.ok(await q('#find-panel').isHidden());
  await keys.press('Control+f');
  assert.ok(await q('#find-value').isVisible());
});

await test(async (page,keys,field,q) => {
  // Suspend an actual local decode, then lock and unlock before it resolves.
  await field.fill('正文');
  await keys.press('Escape');
  await page.evaluate(() => {
    const png = document.createElement('canvas').toDataURL().split(',')[1];
    const bytes = Uint8Array.from(atob(png), c => c.charCodeAt(0));
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes],'图.png',{type:'image/png'}));
    window.pasteImage = () => {
      const event=new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:transfer});
      // Firefox omits File objects on untrusted synthetic clipboard events.
      if(!event.clipboardData?.files.length)Object.defineProperty(event,'clipboardData',{value:transfer});
      return paper.dispatchEvent(event);
    };
    window.dropImage = () => paper.dispatchEvent(new DragEvent('drop',
      {bubbles:true,cancelable:true,dataTransfer:transfer}));
    HTMLImageElement.prototype.decode = () => new Promise(resolve => window.resumeDecode = resolve);
    pasteImage();
  });
  await page.waitForFunction(() => !!window.resumeDecode);
  await toggle(q);
  assert.ok(await q('#insert-image').isDisabled());
  assert.deepEqual(await page.evaluate(() => [pasteImage(),dropImage()]),[false,false]);
  await toggle(q);
  await page.evaluate(() => { resumeDecode(); });
  assert.equal(await contents(page),'正文');
  await toggle(q);
  await q('#new').click();
  await q('dialog button').first().click();
  assert.ok(await page.evaluate(() => state.readOnly && dirty));
  await q('#new').click();
  await q('dialog button').last().click();
  await field.waitFor();
  assert.ok(!await page.evaluate(() => state.readOnly));
  assert.ok(await field.isEditable());
  await toggle(q);
  assert.equal(await field.count(),0);
  const pick = page.waitForEvent('filechooser');
  await q('#open').click();
  await (await pick).setFiles({name:'big.md',mimeType:'text/markdown',buffer:Buffer.alloc(2*1024*1024+1,65)});
  await q('.flow-run').first().waitFor();
  assert.ok(await q('#view').isVisible());
  await toggle(q);
  await keys.press('Control+End');
  await page.waitForFunction(()=>fileInfo.page>10);
  assert.ok(await page.evaluate(()=>state.readOnly&&!dirty));
  assert.equal(await field.count(),0);
  await toggle(q);
  await keys.press('Control+Home');
  await field.waitFor();
  assert.ok(!await page.evaluate(() => state.readOnly));
  assert.ok(await field.isEditable());
  await field.focus();
  await keys.insertText('连续');
  assert.ok(await page.evaluate(() => dirty && state.text.includes('连续')));
});

await test(async (page,keys,field,q) => {
  await field.fill('|甲|乙|\n|---|---|\n|a|本来很长的单元格|\n\n末段');
  await keys.press('Escape');
  await q('#paper td').last().click();
  await q('td input').last().fill('短');
  await keys.press('F8');
  await keys.press('F9');
  const text = await contents(page);
  await toggle(q);
  assert.equal(await q('td').last().innerText(),'短');
  assert.equal(await q('.grid-editor,.typewriter-mode,.focus-mode').count(),0);
  await toggle(q);
  assert.ok(await q('#paper.typewriter-mode.focus-mode').isVisible());
  assert.ok(await q('td input').last().evaluate(el => el === document.activeElement));
  assert.equal(await contents(page),text);
});

await test(async (page,keys,field,q) => {
  // Locking a large paste should preserve rich text without creating an editor.
  const source = '段落内容 🪐\n\n'.repeat(2600);
  await field.evaluate((el,text) => {
    el.value = text;
    el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertFromPaste'}));
  }, source);
  await toggle(q);
  assert.ok(await q('.flow-run p').first().isVisible());
  assert.equal(await field.count(),0);
  assert.ok(await q('#view').isEnabled());
  await toggle(q);
  assert.ok(await field.isEditable());
  assert.equal(await contents(page),source);
});
console.log('Read-only draft integrity, history, selection, find, export, async images and file boundaries OK');
