import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {pendingSelection,checkRestoredCount} from './support/pending-input.mjs';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(10000);
  const select=pendingSelection(p,q);
  for(const raw of [false,true]){
    await select(raw);
    if(raw){
      await p.evaluate(()=>release());await p.waitForFunction(()=>!!streamSelection.current?.data);
    }else{
      await k.insertText('稿');await k.press('Control+s');
    }
    await p.evaluate(()=>{
      window.range=streamSelection.current;
      window.picked=0;
      // Do not open a file chooser or read a system clipboard in this test.
      document.getElementById('image-files').addEventListener('click',event=>{event.preventDefault();picked++});
      if(navigator.clipboard)Object.defineProperty(navigator.clipboard,'readText',{value:async()=>{picked++;return ''}});
    });
    async function retained(label){
      assert.ok(await p.evaluate(()=>streamSelection.current===range&&
        !document.querySelector('dialog[open]')&&!picked&&!downloads.length&&!dirty&&!pageEdits.size&&
        streamInput.pending===!state.raw&&document.activeElement?.id==='stream-selection'&&exact(null)),
      label+' must retain the original range');
    }
    for(const id of ['insert-table','insert-code-block','formula','insert-toc','insert-image','insert-image-link']){
      await q('#'+id).click();await retained(id);
    }
    await k.press('Control+Shift+i');await retained('image link shortcut');
    if(!raw){
      await p.evaluate(()=>release());
      await p.waitForFunction(()=>downloads.length===1);
      assert.ok(await p.evaluate(()=>exact('稿',downloads[0])));
    }else{
      await p.evaluate(()=>{
        const event=new ClipboardEvent('paste',{cancelable:true,bubbles:true,clipboardData:new DataTransfer()});
        event.clipboardData.setData('text/plain','远距粘贴');
        document.activeElement.dispatchEvent(event);
      });
      assert.ok(await p.evaluate(()=>dirty&&exact('远距粘贴')));
    }
    await k.press('Control+z');
    await p.waitForFunction(()=>!dirty&&!!streamSelection.current?.data);
    assert.ok(await p.evaluate(()=>exact(null)));
    await checkRestoredCount(p);
  }
});
console.log('Block and image tools preserve cross-page selections, saving and paste');
