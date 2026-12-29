import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await k.insertText('# 轨迹验证');
  await k.press('Enter');
  assert.equal(await q('h1').textContent(),'轨迹验证');
  await k.insertText('**加粗** 与 $x^2$');
  await k.press('Enter');
  assert.equal(await q('p strong').textContent(),'加粗');
  assert.equal(await q('math').count(),0);
  await k.insertText('中文🧪');
  await f.selectText();
  await k.press('Control+b');
  assert.equal(await f.inputValue(),'**中文🧪**');
  await k.press('Escape');
  await q('h1').click();
  assert.equal(await f.inputValue(),'# 轨迹验证');
  await k.press('Control+/');
  const source='# 轨迹验证\n\n**加粗** 与 $x^2$\n\n**中文🧪**';
  assert.equal(await f.inputValue(),source);
  await q('#source').click();
  await k.press('Escape');
  assert.equal(await q('h1').textContent(),'轨迹验证');
  await q('#source').click();
  assert.equal(await f.inputValue(),source);
});
await test(async(p,k,f,q)=>{
  await k.insertText('- [x] 甲');
  await k.press('Enter');
  assert.equal(await f.inputValue(),'- [x] 甲\n- [ ] ');
  await k.press('Enter');
  assert.equal(await q('input:checked').count(),1);
  await k.insertText('测试');
  await f.dispatchEvent('compositionstart');
  await k.press('Enter');
  await f.dispatchEvent('compositionend');
  assert.equal(await q('textarea').count(),1);
});
console.log('single column, selection, list, source round-trip OK');

await test(async(p,k,f,q)=>{
  await k.insertText('甲');await k.press('Shift+Enter');await k.insertText('乙');
  assert.equal(await f.inputValue(),'甲\n乙');
  await k.press('Enter');await k.insertText('丙');
  assert.equal(await p.evaluate(()=>state.text),'甲\n乙\n\n丙');
  await k.press('Escape');assert.equal(await q('#paper p').count(),2);
  await q('#source').click();
  assert.equal(await f.inputValue(),'甲\n乙\n\n丙');
});
