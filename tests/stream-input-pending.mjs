import {pendingSelection} from './support/pending-input.mjs';
import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(10000);
  const select=pendingSelection(p,q);
  await select();
  await k.type('ABC');
  await k.insertText('书🌿');
  await k.insertText('书🌿');
  await k.insertText('👩🏽‍💻');
  await k.press('Backspace');
  await k.press('Control+s');
  assert.ok(await p.evaluate(()=>streamInput.pending&&!dirty&&!downloads.length&&
    !window.dispatchEvent(new Event('beforeunload',{cancelable:true}))&&!canReplaceDocument()));
  // A completed picker read must not reset the waiting input queue or
  // redirect its deferred save, even for an otherwise clean document.
  assert.ok(await p.evaluate(async()=>{
    const before=browserFile;
    await webOpen(new File(['新文档'],'意外切换.md'));
    return streamInput.pending&&before===browserFile&&!downloads.length&&
      !document.querySelector('dialog[open]')&&document.querySelector('#toast').textContent.includes('先结束输入');
  }));
  await p.evaluate(()=>release());
  await p.waitForFunction(()=>!streamInput.pending&&downloads.length===1&&dirty);
  assert.ok(await p.evaluate(()=>exact('ABC书🌿书🌿',downloads[0])));
  await k.type('D');
  assert.ok(await p.evaluate(()=>exact('ABC书🌿书🌿D')));
  await k.press('Control+z');
  assert.ok(await p.evaluate(()=>exact('ABC书🌿书🌿')));
  await k.press('Control+z');
  await p.waitForFunction(()=>streamSelection.current?.data&&!dirty);
  assert.ok(await p.evaluate(()=>exact(null)));
  assert.equal(await p.evaluate(()=>streamSelection.current.span.direction),'backward');
  await k.press('Control+Shift+z');
  assert.ok(await p.evaluate(()=>exact('ABC书🌿书🌿')));
  await p.evaluate(()=>{window.reopening=webOpen(new File([downloads[0]],'下载副本.md'))});
  await p.getByRole('button',{name:'放弃更改',exact:true}).click();
  await p.evaluate(()=>reopening);
  assert.ok(await p.evaluate(()=>!dirty&&state.large&&state.text.startsWith('前😀ABC书🌿书🌿\n\n结尾')&&exact('ABC书🌿书🌿')));

  await select(true);
  await p.evaluate(()=>{
    const event=new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:new DataTransfer()});
    event.clipboardData.setData('text/plain','粘贴🌸\r\n');
    document.activeElement.dispatchEvent(event);
  });
  await k.insertText('新');
  await p.evaluate(()=>release());
  await p.waitForFunction(()=>dirty&&!streamInput.pending);
  assert.ok(await p.evaluate(()=>exact('粘贴🌸\r\n新')));

  await select();
  await k.press('Delete');
  assert.ok(await p.evaluate(()=>streamInput.pending&&!dirty));
  await p.evaluate(()=>release());
  await p.waitForFunction(()=>dirty&&!streamInput.pending);
  assert.ok(await p.evaluate(()=>exact('')));

  await select();
  await k.type('cancel');await k.press('Control+s');await k.press('Control+z');
  await p.evaluate(()=>release());
  await p.waitForFunction(()=>streamSelection.current?.data);
  assert.ok(await p.evaluate(()=>!streamInput.pending&&!dirty&&!downloads.length&&exact(null)));
  await select();
  await k.type('cancel');await k.press('Control+s');await k.press('Escape');
  await p.evaluate(()=>release());
  await p.waitForFunction(()=>!!active?.field&&!flow.reading);
  assert.ok(await p.evaluate(()=>!streamInput.pending&&!dirty&&!downloads.length&&!streamSelection.current&&exact(null)));

  await select();
  await k.insertText('保留 <x>');await k.press('Control+s');
  await p.evaluate(()=>{window.failRead=true;release()});
  assert.equal(await q('#stream-input-recovery textarea').inputValue(),'保留 <x>');
  assert.ok(await p.evaluate(()=>!streamInput.pending&&!dirty&&!downloads.length&&streamSelection.current&&exact(null)));
  await q('#stream-input-recovery').getByRole('button',{name:'关闭',exact:true}).click();
  await q('#stream-input-recovery').waitFor({state:'detached'});

  // The delayed read may finish while the user is still choosing a
  // candidate. No marked syllables may reach either history or the file.
  await select();
  await k.type('a');
  const cdp=p.context().browser().browserType().name()==='chromium'?await p.context().newCDPSession(p):null;
  if(cdp)await cdp.send('Input.imeSetComposition',{text:'zhong',selectionStart:5,selectionEnd:5});
  else await p.evaluate(()=>document.activeElement.dispatchEvent(
    new CompositionEvent('compositionstart',{bubbles:true,data:'zhong'})));
  await k.press('Control+s');
  await p.evaluate(()=>release());
  await p.waitForFunction(()=>streamSelection.current?.data);
  assert.ok(await p.evaluate(()=>composing&&streamInput.pending&&!dirty&&!downloads.length));
  if(cdp)await cdp.send('Input.insertText',{text:'中文'});
  else await p.evaluate(()=>document.activeElement.dispatchEvent(
    new CompositionEvent('compositionend',{bubbles:true,data:'中文'})));
  await p.waitForFunction(()=>!composing&&!streamInput.pending&&downloads.length===1);
  assert.ok(await p.evaluate(()=>exact('a中文',downloads[0])));
  await k.press('Control+z');
  await p.waitForFunction(()=>streamSelection.current?.data&&!dirty);
  assert.ok(await p.evaluate(()=>exact(null)));
});
console.log('Pending remote edits survive typing, paste, deferred download/reopen, cancellation, history and read failures');
