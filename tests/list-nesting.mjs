import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async (p,k,f,q)=>{
  await f.fill('- 甲\n- [x] 星球');
  await k.press('Tab');
  assert.equal(await f.inputValue(),'- 甲\n  - [x] 星球');
  await k.press('Enter');
  assert.equal(await f.inputValue(),'- 甲\n  - [x] 星球\n  - [ ] ');
  await k.press('Enter');
  assert.equal(await f.inputValue(),'- 甲\n  - [x] 星球\n- [ ] ');
  await k.insertText('收尾');await k.press('Escape');
  assert.equal(await q('ul ul input').count(),1);
  await q('ul ul li').click();
  await f.evaluate(t=>t.setSelectionRange(10,10));
  await k.press('Shift+Tab');
  assert.equal(await f.inputValue(),'- 甲\n- [x] 星球\n- [ ] 收尾');
  await k.press('Control+z');
  assert.equal(await f.inputValue(),'- 甲\n  - [x] 星球\n- [ ] 收尾');
  await f.fill('> 12. [x] 测试');await k.press('Enter');
  assert.equal(await f.inputValue(),'> 12. [x] 测试\n> 13. [ ] ');
  await k.press('Enter');
  assert.equal(await f.inputValue(),'> 12. [x] 测试\n> ');
})
