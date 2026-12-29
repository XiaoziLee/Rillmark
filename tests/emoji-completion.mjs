import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await f.fill('🌟中文');
  await k.type(':smi');
  const chosen=q('#emoji-list [aria-selected=true]');
  assert.equal(await chosen.getAttribute('title'),':smile:');
  await k.press('ArrowDown');
  assert.notEqual(await chosen.getAttribute('title'),':smile:');
  await k.press('ArrowUp');await k.press('Tab');
  assert.equal(await q('#emoji-list').count(),0);
  assert.equal(await q('.typeset p').textContent(),'🌟中文😄');
  assert.equal(await p.evaluate(()=>state.text),'🌟中文:smile:');
  await k.press('Control+z');
  assert.equal(await f.inputValue(),'🌟中文:smi');
  assert.equal(await f.evaluate(el=>el.selectionStart),'🌟中文:smi'.length);
  await k.press('Control+Shift+z');
  assert.equal(await f.inputValue(),'🌟中文:smile:');
  await k.type(':+');await k.press('Enter');
  assert.equal(await f.inputValue(),'🌟中文:smile::+1:');
  await k.type(':ro');
  await k.press('Escape');
  assert.equal(await q('#emoji-list').count(),0);
  assert.equal(await f.inputValue(),'🌟中文:smile::+1::ro');
  await k.type('c');
  await q('#emoji-list [title=":rocket:"]').click();
  assert.equal(await f.inputValue(),'🌟中文:smile::+1::rocket:');
  await k.press('Escape');
  assert.equal(await q('#paper p').textContent(),'🌟中文😄👍🚀');
});

await test(async(p,k,f,q)=>{
  await f.fill('测试:正文');
  await f.evaluate(el=>el.setSelectionRange(2,2));
  await k.type(':hea');
  const rect=await q('#emoji-list').boundingBox();
  assert.ok(rect&&rect.x>=0&&rect.y>=0&&rect.x+rect.width<=320&&rect.y+rect.height<=470);
  await k.press('Enter');
  assert.equal(await f.inputValue(),'测试:heart:正文');
  assert.equal(await f.evaluate(el=>el.selectionStart),'测试:heart:'.length);
  await k.type(':smi');
  assert.equal(await q('#emoji-list').count(),1);
  await k.press('ArrowLeft');
  assert.equal(await q('#emoji-list').count(),0);
  await k.press('ArrowRight');
  await k.type('l');
  await f.dispatchEvent('compositionstart');
  assert.equal(await q('#emoji-list').count(),0);
  await f.dispatchEvent('compositionend');
  await q('#source').click();await k.press('End');await k.type(':smi');
  assert.equal(await q('#emoji-list').count(),0);
},{width:320,height:470});

await test(async(p,k,f,q)=>{
  for(const prefix of ['https://example.test/', '文本\\', '\x60代码 ', '~~~txt\n', '$\\text{','$$\n', '---\ntitle: ']){
    await f.fill(prefix);await k.type(':smi');
    assert.equal(await q('#emoji-list').count(),0,prefix);
    assert.equal(await f.inputValue(),prefix+':smi');
  }
  await q('#view').click();
  await q('#syntax-emojiCompletion').click();
  await k.press('Escape');
  await p.reload();await p.waitForSelector('body[data-ready]');
  await f.fill('试试');await k.type(':smi');
  assert.equal(await q('#emoji-list').count(),0);
  await k.type('le:');
  assert.equal(await q('.typeset p').textContent(),'试试😄');
});
console.log('keyboard and pointer emoji completion, IME, undo, narrow view, source mode and disabled suggestions OK');
