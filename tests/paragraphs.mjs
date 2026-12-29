import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await q('#source').click();await k.insertText('🌏甲\n乙\n丙');
  const select=()=>f.evaluate(x=>x.setSelectionRange(0,6));
  await select();
  await q('#headings').selectOption('numbers');
  assert.equal(await f.inputValue(),'1. 🌏甲\n2. 乙\n丙');
  await k.press('Control+Shift+8');
  assert.equal(await f.inputValue(),'- 🌏甲\n- 乙\n丙');
  await k.press('Control+Shift+9');
  assert.equal(await f.inputValue(),'- [ ] 🌏甲\n- [ ] 乙\n丙');
  await k.press('Control+Shift+9');
  assert.equal(await f.inputValue(),'🌏甲\n乙\n丙');
  await select();
  await q('#headings').selectOption('quote');
  assert.equal(await f.inputValue(),'> 🌏甲\n> 乙\n丙');
  await k.press('Control+z');assert.equal(await f.inputValue(),'🌏甲\n乙\n丙');
  await q('#source').click();await f.selectText();
  await q('#headings').selectOption('tasks');
  assert.equal(await f.inputValue(),'- [ ] 🌏甲\n- [ ] 乙\n- [ ] 丙');
  await k.press('Escape');
  assert.equal(await q('#paper input[type=checkbox]').count(),3);
})
