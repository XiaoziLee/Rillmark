import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {pendingSelection} from './support/pending-input.mjs';

await test(async(p,k,_f,q)=>{
  p.setDefaultTimeout(12000);
  const select=pendingSelection(p,q);
  async function saved(expected){
    await p.waitForFunction(()=>downloads.length===1&&!streamInput.pending&&dirty);
    assert.ok(await p.evaluate(async text=>await exact(text,downloads[0])&&await exact(text)&&
      pageHistory.pendingHistory().history.length===1,expected),expected.slice(0,80));
    await k.press('Control+z');
    await p.waitForFunction(()=>!dirty&&!!streamSelection.current?.data);
    assert.ok(await p.evaluate(()=>streamSelection.current.span.direction==='backward'&&exact(null)));
    await k.press('Control+y');
    await p.waitForFunction(()=>dirty&&!flow.reading);
    assert.ok(await p.evaluate(text=>exact(text),expected));
  }
  for(const key of ['Alt+Backspace','Control+Backspace']){
    await select(true);
    await k.type('keep one two');await k.press('Control+s');
    await k.press(key);await k.press(key);await k.insertText('汉');
    assert.ok(await p.evaluate(()=>streamInput.pending&&!dirty&&!downloads.length));
    await p.evaluate(()=>release());
    await saved('keep 汉');
  }
  const input=(type,inputType,cancelable=false)=>p.evaluate(([type,inputType,cancelable])=>
    document.activeElement.dispatchEvent(new InputEvent(type,{inputType,bubbles:true,cancelable})),
  [type,inputType,cancelable]);
  await select();
  await k.insertText('文稿 👩🏽‍💻');await k.press('Control+s');
  await input('beforeinput','deleteWordBackward');
  await p.evaluate(()=>release());
  await p.waitForFunction(()=>!!streamSelection.current?.data);
  await input('input','deleteWordForward');
  assert.ok(await p.evaluate(()=>streamInput.pending&&!dirty&&!downloads.length));
  await input('input','deleteWordBackward');
  await saved('文稿 ');

  await select();
  await k.insertText('段落 e\u0301');await k.press('Control+s');
  assert.equal(await input('beforeinput','deleteWordBackward',true),false);
  await k.insertText('稿');await p.evaluate(()=>release());
  await saved('段落 稿');

  // The first key deletes the selection, not either neighbouring word.
  await select();
  await k.press('Control+Delete');await k.press('Control+s');
  await p.evaluate(()=>release());
  await saved('');

  await select();
  await input('beforeinput','deleteWordForward');await k.press('Control+s');
  await p.evaluate(()=>release());
  await p.waitForFunction(()=>!!streamSelection.current?.data);
  assert.ok(await p.evaluate(()=>streamInput.pending&&!dirty&&!downloads.length));
  await input('input','deleteWordForward');
  await saved('');

  await select();
  await k.type('keep failed');await k.press('Control+Backspace');await k.press('Control+s');
  await p.evaluate(()=>{window.failRead=true;release()});
  assert.equal(await q('#stream-input-recovery textarea').inputValue(),'keep failed');
  assert.ok(await p.evaluate(()=>!dirty&&!downloads.length&&!pageHistory.pendingHistory().history.length&&exact(null)));

  // A hidden field cannot answer a request for the visual line boundary.
  // Refusing it must keep both earlier and later typing and the deferred save.
  for(const mode of ['line','missing','long','newline']){
    await select();
    const text=mode==='long'?'x'.repeat(2200):'keep this';
    await k.insertText(text);await k.press('Control+s');
    if(mode==='missing')await p.evaluate(()=>Object.defineProperty(Intl,'Segmenter',{value:undefined}));
    if(mode==='line')await k.press('Meta+Backspace');
    else await k.press(mode==='newline'?'Alt+Delete':'Control+Backspace');
    if(mode==='line')assert.match(await q('#toast').textContent(),/保留输入和保存请求/);
    await k.insertText('尾');
    await p.evaluate(()=>release());
    if(mode!=='line')await p.waitForFunction(()=>document.querySelector('#toast').textContent.includes('未按词删除'));
    await saved(text+'尾');
  }
});
console.log('Pending word keys preserve prior input, confirmed directions, deferred save and exact undo');
