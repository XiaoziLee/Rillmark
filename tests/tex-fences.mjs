import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await k.insertText('\\[');
  await k.press('Enter');
  assert.equal(await f.inputValue(),'\\[\n\n\\]');
  assert.match(await q('.equation').textContent(),/输入 LaTeX/);
  await k.insertText('\\sqrt{2}');
  assert.equal(await q('.equation msqrt').count(),1);
  await k.press('Control+Enter');
  await k.insertText('正文');
  assert.equal(await q('msqrt').count(),1);
  await q('msqrt').click();
  assert.equal(await f.inputValue(),'\\[\n\\sqrt{2}\n\\]');
  await q('#source').click();
  assert.equal(await f.inputValue(),'\\[\n\\sqrt{2}\n\\]\n\n正文');
});
console.log('Bracket display math entry, live preview, re-entry and source round-trip OK');
await test(async(p,k,f,q)=>{
  const source='见 \\(x^2\\) 和 \\(y_1\\)';
  const suffix='行内 \\(\\sqrt{3}\\)';
  const cursor=()=>f.evaluate(field=>field.selectionStart);
  await k.insertText(source);
  await q('#inline').click();
  assert.equal(await q('#paper math').count(),2);
  await q('#paper msup').click();
  assert.equal(await f.inputValue(),source);
  // Clicking the superscript edits its own formula, before the first \).
  assert.equal(await cursor(),source.indexOf('\\)'));
  await k.insertText('+\\sqrt{3}');
  assert.equal(await f.inputValue(),'见 \\(x^2+\\sqrt{3}\\) 和 \\(y_1\\)');
  assert.equal(await q('.inline-preview msqrt').count(),1);
  await k.press('Control+z');
  assert.equal(await f.inputValue(),source);
  assert.equal(await cursor(),source.indexOf('\\)'));
  // Append a separate expression in the paragraph, outside both delimiters.
  // On macOS WebKit and Firefox bind End to viewport navigation.
  const macLine=process.platform==='darwin'&&p.context().browser().browserType().name()!=='chromium';
  await k.press(macLine?'Meta+ArrowRight':'End');
  assert.equal(await cursor(),source.length);
  await k.insertText(suffix);
  assert.equal(await f.inputValue(),source+suffix);
  assert.equal(await q('.typeset msqrt').count(),1);
  await k.press('Escape');
  assert.equal(await q('msqrt').count(),1);
  assert.equal(await q('#paper math').count(),3);
  await q('#source').click();
  assert.equal(await f.inputValue(),source+suffix);
});
console.log('Parenthesized inline TeX preserves the underlying Markdown OK');
