import {test} from './browser.mjs';
import {pendingSelection} from './support/pending-input.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(12000);
  const select=pendingSelection(p,q);
  const event=(type,data)=>p.evaluate(([type,data])=>document.activeElement.dispatchEvent(
    new CompositionEvent(type,{bubbles:true,data})),[type,data]);
  const settle=()=>p.evaluate(()=>new Promise(resolve=>setTimeout(resolve,40)));
  const begin=async mode=>{
    await select();
    await event('compositionstart','shou');
    await k.press('Control+s');
    assert.ok(await p.evaluate(()=>composing&&!streamInput.pending&&!downloads.length&&!dirty),mode);
  };
  const recovery=q('#stream-input-recovery');
  await begin('failed');
  await p.evaluate(()=>{window.failRead=true;release()});
  await p.waitForFunction(()=>!!streamSelection.current?.reason);
  await event('compositionend','首');
  await recovery.waitFor();await settle();
  assert.equal(await recovery.locator('textarea').inputValue(),'首');
  assert.ok(await p.evaluate(()=>!dirty&&!downloads.length&&exact(null)),'failed first commit must not save an older version');
  await p.evaluate(()=>{saveFile();saveFile(false,true)});
  assert.equal(await p.evaluate(()=>downloads.length),0);
  await recovery.getByRole('button',{name:'关闭',exact:true}).click();

  await begin('cancel');
  await event('compositionend','');
  await settle();await p.evaluate(()=>release());
  await p.waitForFunction(()=>!composing&&!!streamSelection.current?.data);
  assert.ok(await p.evaluate(()=>downloads.length===1&&exact(null,downloads[0])),'save after cancellation must resolve');
  await k.insertText('后');await k.press('Control+s');
  await p.waitForFunction(()=>downloads.length===2);
  assert.ok(await p.evaluate(()=>exact('后',downloads[1])));

  for(const ready of [true,false]){
    await begin('commit');
    if(ready){
      await p.evaluate(()=>release());await p.waitForFunction(()=>!!streamSelection.current?.data);
    }
    await event('compositionend','首');
    if(!ready){
      await settle();
      assert.ok(await p.evaluate(()=>!downloads.length&&streamInput.pending));
      await p.evaluate(()=>release());
    }
    await p.waitForFunction(()=>!composing&&!streamInput.pending&&dirty);
    await settle();
    assert.ok(await p.evaluate(()=>downloads.length===1&&exact('首',downloads[0])));
  }
  await begin('clear');
  await p.evaluate(()=>{streamSelection.clear();release()});
  await settle();
  assert.equal(await p.evaluate(()=>downloads.length),0);
  await p.evaluate(()=>saveFile());await settle();
  assert.ok(await p.evaluate(()=>downloads.length===1&&exact(null,downloads[0])));
});
console.log('First composition save follows its original selection, cancels on failed input and never blocks later saves');
