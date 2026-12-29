import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  await f.fill('甲🌏星');await f.evaluate(t=>t.setSelectionRange(1,3));
  await k.press('Control+u');
  assert.equal(await f.inputValue(),'甲<u>🌏</u>星');
  await k.press('Control+u');
  assert.equal(await f.inputValue(),'甲🌏星');
  await q('[data-format=mark]').click();
  assert.equal(await f.inputValue(),'甲<mark>🌏</mark>星');
  await k.press('Escape');
  assert.equal(await q('#paper mark').textContent(),'🌏');
  await k.press('Control+z');
  assert.equal(await f.inputValue(),'甲🌏星');
  await f.selectText();await q('[data-format=underline]').click();
  await k.press('Escape');
  assert.equal(await q('#paper u').textContent(),'甲🌏星');
},{width:360,height:700})
