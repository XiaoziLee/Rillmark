import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await k.type('# ');
  await k.insertText('行内格式');
  await q('.typeset h1').waitFor();
  await k.press('Enter');
  await k.type('**bold**');
  await q('.typeset strong').waitFor();
  assert.equal(await f.inputValue(),'**bold**');
  await k.insertText(' 与 ');
  assert.equal(await q('.typeset strong').innerText(),'bold');
  await k.press('ArrowLeft');
  assert.equal(await q('.typeset').count(),0);
  // End scrolls the viewport on macOS WebKit without moving the caret.
  await f.evaluate(el=>el.setSelectionRange(el.value.length,el.value.length));
  await k.insertText('*斜体*');
  assert.equal(await q('.typeset em').textContent(),'斜体');
  await f.dispatchEvent('compositionstart');
  assert.equal(await q('.typeset').count(),0);
  await f.dispatchEvent('compositionend');
  await q('#source').click();
  assert.equal(await f.inputValue(),'# 行内格式\n\n**bold** 与 *斜体*');
});
console.log('inline highlighting, caret reveal and IME fallback OK');
