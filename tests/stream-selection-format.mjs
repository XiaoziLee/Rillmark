import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {pendingSelection} from './support/pending-input.mjs';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(10000);
  const select=pendingSelection(p,q);
  for(const [raw,pending] of [[true,true],[false,false]]){
    await select(raw);
    if(pending){
      await k.insertText('先');await k.press('Control+s');
    }else{
      await p.evaluate(()=>release());
      await p.waitForFunction(()=>!!streamSelection.current?.data);
    }
    const expected=await p.evaluate(()=>{
      const {span}=streamSelection.current;
      return {pending:streamInput.pending,span,inline:state.inline};
    });
    async function retained(label){
      const actual=await p.evaluate(async()=>({
        pending:streamInput.pending,span:streamSelection.current?.span,inline:state.inline,
        clean:!dirty&&!pageEdits.size,unchanged:await exact(null),saved:downloads.length,
        selected:document.activeElement?.id==='stream-selection',
        dialog:!!document.querySelector('dialog[open]')
      }));
      assert.deepEqual(actual,{...expected,clean:true,unchanged:true,saved:0,selected:true,dialog:false},
        label+' from '+(pending?'pending source':'loaded preview'));
    }
    await retained('initial selection');
    // Once the full selection is available, headings have their own
    // page-aware command. They must still wait behind queued input.
    if(pending){
      await k.press('Control+1');await retained('pending heading');
      await p.evaluate(()=>executeEditorCommand('promote'));await retained('pending promotion');
      await k.press('Control+b');await retained('pending bold shortcut');
      await k.press('Control+i');await retained('pending italic shortcut');
      await k.press('Control+Shift+x');await retained('pending strike shortcut');
      await p.evaluate(()=>executeEditorCommand('strike'));await retained('pending strike menu');
      await p.evaluate(()=>executeEditorCommand('code'));await retained('pending code');
      await p.evaluate(()=>executeEditorCommand('bold'));await retained('pending bold menu');
      await q('#tools button[title^="粗体"]').click();await retained('pending bold toolbar');
    }
    for(const key of ['Control+Shift+7','Control+Shift+8','Control+Shift+9','Meta+Shift+Period']){
      await k.press(key);await retained(key);
    }
    await q('#headings').selectOption('bullets');
    await retained('toolbar menu');
    for(const action of ['quote','toggleTasks','inlineMath','link','underline','clear-format']){
      await p.evaluate(action=>executeEditorCommand(action),action);
      await retained(action);
    }
    await q('#tools button[title^="插入链接"]').click();await retained('toolbar inline style');
    if(pending){
      await k.insertText('后');await p.evaluate(()=>release());
      await p.waitForFunction(()=>downloads.length===1&&!streamInput.pending);
      assert.ok(await p.evaluate(()=>exact('先后',downloads[0])));
    }else{
      const text=await p.evaluate(()=>{
        const clip=new DataTransfer();
        const event=new ClipboardEvent('cut',{bubbles:true,cancelable:true,clipboardData:clip});
        document.activeElement.dispatchEvent(event);
        return event.clipboardData.getData('text/plain');
      });
      assert.ok(text.startsWith('甲\n')&&text.endsWith('末尾'));
      assert.ok(await p.evaluate(()=>dirty&&exact('')));
    }
    await k.press('Control+z');
    await p.waitForFunction(()=>!dirty&&!!streamSelection.current?.data);
    assert.ok(await p.evaluate(()=>streamSelection.current.span.direction==='backward'&&exact(null)));
  }
});
console.log('Remote formatting never edits a stale caret, cancels queued input or redirects a cut');
