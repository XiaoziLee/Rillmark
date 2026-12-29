import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  const box=q('#shortcuts-panel'),input=box.locator('input'),commands=box.locator('select');
  const click=name=>box.getByRole('button',{name,exact:true}).click();
  const open=async()=>{await q('#view').click();await q('#shortcuts').click()};
  await f.fill('星空');await f.selectText();await open();
  await input.press('Control+i');assert.match(await box.locator('output').textContent(),/斜体/);
  assert.ok(await box.getByText('保存',{exact:true}).isDisabled());
  await input.press('Control+s');assert.match(await box.locator('output').textContent(),/保留/);
  await input.press('b');assert.match(await box.locator('output').textContent(),/请使用/);
  await input.press('Control+Shift+b');await click('保存');
  await f.focus();await f.selectText();await k.press('Control+b');assert.equal(await f.inputValue(),'星空');
  await k.press('Control+Shift+b');assert.equal(await f.inputValue(),'**星空**');
  await k.press('Control+z');assert.equal(await f.inputValue(),'星空');
  await p.reload();await q('body[data-ready]').waitFor();
  await f.fill('重开');await f.selectText();
  await f.dispatchEvent('keydown',{code:'KeyB',key:'B',ctrlKey:true,shiftKey:true,isComposing:true});
  assert.equal(await f.inputValue(),'重开');
  await k.press('Control+Shift+b');assert.equal(await f.inputValue(),'**重开**');
  await open();await commands.selectOption('italic');await input.press('Control+Shift+b');
  assert.match(await box.locator('output').textContent(),/粗体/);await click('取消');
  await open();await commands.selectOption('italic');await input.press('Control+b');await click('保存');
  await f.fill('🌏');await f.selectText();await k.press('Control+b');
  assert.equal(await f.inputValue(),'*🌏*');
  await open();await click('全部恢复默认');await click('保存');
  await f.fill('复位');await f.selectText();await k.press('Control+b');
  assert.equal(await f.inputValue(),'**复位**');
  for(const value of ['{','{"bold":"Mod+KeyS"}','{"bold":"Mod+KeyI"}','{"bold":42,"x":"F8"}']){
    await p.evaluate(raw=>localStorage.setItem('rillmark.shortcuts.v1',raw),value);
    await p.reload();await q('body[data-ready]').waitFor();
    await f.fill('默认');await f.selectText();await k.press('Control+b');
    assert.equal(await f.inputValue(),'**默认**');
  }
},{width:390,height:710});
