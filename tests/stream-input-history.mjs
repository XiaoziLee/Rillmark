import {test} from './browser.mjs';
import {pendingSelection,checkRestoredCount} from './support/pending-input.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(12000);
  const select=pendingSelection(p,q);
  const prepare=async()=>{
    await select();
    await p.evaluate(()=>{
      // Give both stacks a real alternative to replay while we wait.
      const {page,offset,next,text:original}=flow.store.pieces[0].entry;
      const row={page,offset,next,original};
      for(const forward of [false,true]){
        const text=original+(forward?'之前的重做':'之前的撤销');
        pageHistory.restoreHistory([[{...row,text}]],forward);
      }
    });
    await k.insertText('先');await k.press('Control+s');
  };
  const nativeHistory=(inputType,paperEvent=false)=>p.evaluate(([inputType,paperEvent])=>{
    const target=paperEvent?paper:document.activeElement;
    return !target.dispatchEvent(new InputEvent('beforeinput',{inputType,bubbles:true,cancelable:true}));
  },[inputType,paperEvent]);
  const retained=async label=>assert.ok(await p.evaluate(()=>streamInput.pending&&!dirty&&
    !pageEdits.size&&!downloads.length&&!streamInput.recovering&&exact(null)),label);
  await prepare();
  for(const key of ['Control+Shift+z','Meta+Shift+z','Control+y']){
    await k.press(key);await retained(key);
  }
  await p.evaluate(()=>executeEditorCommand('redo'));await retained('menu redo');
  for(const paperEvent of [false,true]){
    assert.ok(await nativeHistory('historyRedo',paperEvent));await retained('historyRedo');
  }
  assert.ok(await p.evaluate(()=>{
    const e=new KeyboardEvent('keydown',{key:'z',ctrlKey:true,altKey:true,bubbles:true,cancelable:true});
    Object.defineProperty(e,'getModifierState',{value:key=>key==='AltGraph'});
    return document.activeElement.dispatchEvent(e);
  }));
  await retained('AltGr printable key');
  await k.insertText('后');await p.evaluate(()=>release());
  await p.waitForFunction(()=>downloads.length===1&&!streamInput.pending);
  assert.ok(await p.evaluate(()=>exact('先后',downloads[0])));
  await k.press('Control+z');await p.waitForFunction(()=>!dirty);
  assert.ok(await p.evaluate(()=>exact(null)));
  await checkRestoredCount(p);
  for(const action of ['menu','historyUndo','key']){
    await prepare();
    if(action==='menu')await p.evaluate(()=>executeEditorCommand('undo'));
    else if(action==='key')await k.press('Control+z');
    else assert.ok(await nativeHistory('historyUndo'));
    await p.evaluate(()=>release());
    await p.waitForFunction(()=>!!streamSelection.current?.data);
    assert.ok(await p.evaluate(()=>!dirty&&!streamInput.pending&&!streamInput.recovering&&
      !pageEdits.size&&!downloads.length&&exact(null)),action);
    await checkRestoredCount(p);
  }
});
console.log('Pending input owns keyboard, native and menu history without confusing redo or AltGr for cancellation');
