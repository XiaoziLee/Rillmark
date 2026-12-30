import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const live=q('.mac-structured > blockquote.markdown-alert');
  const open=async()=>{
    await p.evaluate(()=>loadFile({name:'Notes.md',text:''}));
    await f.focus();
  };
  const check=async(text,at=text.length)=>{
    assert.equal(await p.evaluate(()=>serialized()),text);
    assert.deepEqual(await f.evaluate(el=>[el.selectionStart,el.selectionEnd]),[at,at]);
  };
  const colors=new Set();
  for(const kind of ['TIP','warning','NoTe','IMPORTANT','CAUTION']){
    const header='> [!'+kind+']',first=header+'\n>\n> ';
    await open();
    await k.type(header.slice(0,-1));
    await check(header,header.length-1);
    assert.equal(await live.count(),0);
    assert.equal(await q('.mac-structured .mac-quote-line').textContent(),header.slice(2));
    await k.type(']');await check(first);
    assert.equal(await live.locator('.markdown-alert-title svg').count(),1);
    assert.equal(await live.locator('.mac-quote-line .inline-caret').count(),1);
    colors.add(await live.evaluate(el=>getComputedStyle(el).borderLeftColor));
    await k.press('Meta+z');await check(header,header.length-1);
    await k.press('Meta+Shift+z');await check(first);
    assert.equal(await live.count(),1);
    await k.insertText('First');await k.press('Enter');await k.insertText('Second');
    const two=first+'First\n>\n> Second';
    await check(two);
    await k.press('Enter');await k.press('Enter');await k.insertText('After');
    await check(two+'\n\nAfter',5);
    assert.equal(await q('#paper .markdown-alert-title').count(),1);
    assert.equal(await f.inputValue(),'After');
  }
  assert.equal(colors.size,5);
  await open();await k.type('> ');await k.insertText('[!TIP]');
  await check('> [!TIP]\n>\n> ');
  await k.press('Backspace');await check('> [!TIP]');
  assert.equal(await q('.mac-structured .mac-quote-line').textContent(),'[!TIP]');
  await k.insertText('X');await check('> [!TIP]X');
  await open();await k.insertText('> [!NOTE]');await k.press('Enter');await k.type('Body');
  await check('> [!NOTE]\n\nBody',4);
  await open();await p.evaluate(()=>pairSettings.bracket=false);
  await k.type('> [!war');await k.insertText('ning');await check('> [!warning');
  await k.type(']');await check('> [!warning]\n>\n> ');
  await k.press('Meta+z');await check('> [!warning');
  await k.press('Meta+Shift+z');await check('> [!warning]\n>\n> ');
  await k.insertText('Take care');await k.press('Meta+ArrowLeft');await k.press('Backspace');
  await k.type('X');await check('> [!warning]XTake care',13);

  // Neither preedit nor cancellation may create a body or an undo entry.
  await open();await k.type('> [!NOTE');
  const mark=async data=>f.evaluate((el,data)=>{
    el.value='> [!NOTE'+data;
    el.setSelectionRange(el.value.length,el.value.length);
    el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertCompositionText',isComposing:true,data}));
  },data);
  await f.dispatchEvent('compositionstart');await mark(']');
  assert.equal(await p.evaluate(()=>serialized()),'> [!NOTE');
  await mark('');await f.dispatchEvent('compositionend');await check('> [!NOTE');
  await f.dispatchEvent('compositionstart');await mark(']');
  await f.evaluate(el=>el.dispatchEvent(new CompositionEvent('compositionend',{data:']',bubbles:true})));
  await check('> [!NOTE]\n>\n> ');
  await k.press('Meta+z');await check('> [!NOTE');
  for(const raw of ['> [!other]','> [!TIP] text','> > [!TIP]','> [!TIP]\n> body','[!TIP]']){
    await open();await k.insertText(raw);await check(raw);
  }
  await p.evaluate(()=>loadFile({name:'Note.md',text:'Intro\n\n> [!TIP]'}));
  await q('#paper p').first().click();await k.press('Meta+ArrowRight');await k.press('Delete');
  await check('Intro\n\n> [!TIP]',5);
  await open();await k.press('Meta+/');await k.type('> [!TIP]');await check('> [!TIP]');
  await k.press('Meta+/');await open();await p.evaluate(()=>syntaxFeatures.alerts=false);
  await k.type('> [!TIP]');await check('> [!TIP]');
  assert.equal(await live.count(),0);
});
console.log('Closing an alert marker starts its body with or without paired brackets, undo and clean exits');
