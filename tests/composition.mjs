import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await f.fill('拼');
  await f.dispatchEvent('compositionstart');
  assert.equal(await p.evaluate(()=>composing),true);
  await p.evaluate(()=>document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{
    ctrlKey:true,key:'b',bubbles:true,cancelable:true
  })));
  assert.equal(await f.inputValue(),'拼');
  await f.evaluate(el=>{el.value='拼音'});
  await f.dispatchEvent('compositionend');
  assert.deepEqual(await p.evaluate(()=>[composing,state.text]),[false,'拼音']);
  await f.selectText();
  await k.press('Control+b');
  assert.equal(await f.inputValue(),'**拼音**');
  await q('#source').click();
  await f.dispatchEvent('compositionstart');
  assert.equal(await p.evaluate(()=>composing),true);
  await f.dispatchEvent('compositionend');
  assert.equal(await p.evaluate(()=>composing),false);
});

// Drive Chromium's composition machinery instead of dispatching synthetic
// DOM events. This exercises intermediate input events and the committed text.
await test(async(p,k,f,q)=>{
  const client=await p.context().newCDPSession(p);
  const compose=text=>client.send('Input.imeSetComposition',{
    text,selectionStart:text.length,selectionEnd:text.length
  });
  await f.focus();
  await compose('pin');
  assert.equal(await p.evaluate(()=>composing),true);
  assert.equal(await f.inputValue(),'pin');
  await compose('pinyin');
  assert.deepEqual(await p.evaluate(()=>[state.text,dirty]),['',false]);
  await p.evaluate(()=>editCommands.execute('delete','line'));
  assert.equal(await f.inputValue(),'pinyin');
  await client.send('Input.insertText',{text:'拼音'});
  assert.deepEqual(await p.evaluate(()=>[composing,state.text]),[false,'拼音']);
  await k.press('Control+z');
  assert.equal(await f.inputValue(),'');
  await k.press('Control+y');
  assert.equal(await f.inputValue(),'拼音');
  await f.selectText();
  await compose('xiezuo');
  await client.send('Input.insertText',{text:'写作'});
  assert.equal(await f.inputValue(),'写作');
  await k.press('Control+z');
  assert.equal(await f.inputValue(),'拼音');
  assert.deepEqual(await f.evaluate(el=>[el.selectionStart,el.selectionEnd]),[0,2]);
  await k.press('End');
  await compose('quxiao');
  await compose('');
  assert.deepEqual(await p.evaluate(()=>[state.text,composing]),['拼音',false]);
});
