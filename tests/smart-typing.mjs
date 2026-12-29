import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await q('#view').click();await q('#syntax-smartTyping').click();
  await k.press('Escape');await f.focus();
  await k.type('"Tea" -- don\'t... one---two');
  assert.equal(await f.inputValue(),'“Tea” – don’t… one—two');
  await f.fill('🪐..');await k.type('.');
  assert.equal(await f.inputValue(),'🪐…');
  await k.press('Control+z');assert.equal(await f.inputValue(),'🪐..');
  for(const before of ['`a','---\nx: ','\\(x+','$x+','[地址](https://example.org/','~~~js\nval=']){
    await f.fill(before);
    await k.type('"a--b..."');
    assert.equal(await f.inputValue(),before+'"a--b..."');
  }
  await f.fill('');await k.type('---');assert.equal(await f.inputValue(),'---');
  await f.fill('');await q('#view').click();await q('#pair-quote').click();
  await k.press('Escape');await f.focus();
  await k.type('"go"');assert.equal(await f.inputValue(),'“go”');
  assert.equal(await f.evaluate(el=>el.selectionStart),4);
  await q('#view').click();await q('#pair-quote').click();await k.press('Escape');
  await q('#source').click();await f.fill('');await k.type('"a--b..."');
  assert.equal(await f.inputValue(),'"a--b..."');
})
