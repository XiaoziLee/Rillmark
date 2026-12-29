import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await k.insertText('```rust');
  await k.press('Enter');
  assert.equal(await f.inputValue(),'```rust\n\n```');
  await k.insertText('let n = "**甲**";');
  await k.press('Enter');
  await k.insertText('|甲|乙|');
  await k.press('Control+Enter');
  assert.equal(await q('pre code.language-rust').innerText(),'let n = "**甲**";\n|甲|乙|\n');
  assert.equal(await q('#paper strong,#paper table').count(),0);
  assert.equal(await q('#paper .syntax-string').textContent(),'"**甲**"');
  await k.insertText('```math');
  await k.press('Enter');
  await k.insertText('x^2');
  assert.equal(await q('.equation msup').count(),1);
});
console.log('code block entry and math fences OK');
