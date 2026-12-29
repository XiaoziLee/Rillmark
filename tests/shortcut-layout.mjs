import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const reset=()=>p.evaluate(()=>{
    loadFile({name:'键盘.md',text:'原文'});
    draw(0,2);
  });
  const chord=(target,code,key,shiftKey=false)=>target.evaluate((el,opts)=>{
    const event=new KeyboardEvent('keydown',{bubbles:true,cancelable:true,ctrlKey:true,...opts});
    el.dispatchEvent(event);
    return event.defaultPrevented;
  },{code,key,shiftKey});
  const editor=(code,key,shift=false)=>chord(f,code,key,shift);
  const expect=async(text,raw=false)=>assert.deepEqual(await p.evaluate(()=>[state.text,state.raw]),[text,raw]);
  const box=q('#shortcuts-panel'),input=box.locator('input'),commands=box.locator('select');
  const button=name=>box.getByRole('button',{name,exact:true});
  const open=async()=>{await q('#view').click();await q('#shortcuts').click()};
  await reset();
  assert.ok(await editor('Digit7','/',true));await expect('1. 原文');
  await reset();
  assert.ok(await editor('Digit1','&'));await expect('# 原文');
  await reset();
  assert.ok(await editor('KeyB','и'));await expect('**原文**');
  await reset();
  assert.ok(await editor('Slash','-'));await expect('原文',true);
  await reset();
  // Unassigned modified combinations must not fall back to plain Mod+B.
  assert.equal(await editor('KeyB','B',true),false);await expect('原文');
  await open();
  await commands.selectOption('source');
  await chord(input,'Digit7','/',true);
  assert.match(await box.locator('output').textContent(),/有序列表/);
  await commands.selectOption('numbers');await button('取消绑定').click();
  await commands.selectOption('source');
  await chord(input,'Digit7','/',true);
  assert.match(await input.inputValue(),/Shift.*7/);
  await button('保存').click();
  const stored=await p.evaluate(()=>JSON.parse(localStorage.getItem('rillmark.shortcuts.v1')));
  assert.deepEqual(stored,{source:'Mod+Shift+Digit7',numbers:''});
  await reset();
  await editor('Slash','-');await expect('原文');
  assert.ok(await editor('Digit7','/',true));await expect('原文',true);
  await reset();
  // A different layout can emit the operating system's copy key from a
  // physical editor key. Keep copy available even after a custom rebind.
  assert.equal(await editor('KeyI','c'),false);await expect('原文');
  await open();
  await chord(input,'KeyI','c');
  assert.match(await box.locator('output').textContent(),/保留/);
  await chord(input,'KeyB','β',true);await button('保存').click();
  await reset();
  assert.equal(await editor('KeyB','C',true),false);await expect('原文');
  await editor('KeyN','b');await expect('原文');
  assert.ok(await editor('KeyB','β',true));await expect('**原文**');
});
console.log('Physical keys, shifted punctuation, logical system shortcuts and unbound defaults stay distinct');
