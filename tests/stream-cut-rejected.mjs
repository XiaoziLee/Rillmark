import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {pendingSelection,checkRestoredCount} from './support/pending-input.mjs';

await test(async(p,k,_f,q)=>{
  const select=pendingSelection(p,q);
  const cut=async()=>p.evaluate(()=>{
    const e=new ClipboardEvent('cut',{bubbles:true,cancelable:true,clipboardData:new DataTransfer()});
    e.clipboardData.setData=()=>{};
    document.activeElement.dispatchEvent(e);
    return [e.defaultPrevented,e.clipboardData.getData('text/plain')];
  });
  const follow=async cancelable=>p.evaluate(cancelable=>{
    const f=document.activeElement;
    const send=type=>f.dispatchEvent(new InputEvent(type,{inputType:'deleteByCut',bubbles:true,cancelable}));
    if(send('beforeinput'))send('input');
  },cancelable);
  for(const when of ['ready','reading','failed','queued']){
    await select(true);
    if(when==='ready'){
      await p.evaluate(()=>release());
      await p.waitForFunction(()=>!!streamSelection.current?.data);
    }
    if(when==='queued'){await k.type('prior');await k.press('Control+s')}
    assert.deepEqual(await cut(),[true,'']);
    await follow(true);await follow(false);
    assert.deepEqual(await p.evaluate(()=>[dirty,pageEdits.size,pageHistory.pendingHistory().history.length,
      streamInput.pending,streamSelection.current?.span.direction]),[false,0,0,when==='queued','backward'],when);
    if(when!=='ready')await p.evaluate(failed=>{window.failRead=failed;release()},when==='failed');
    await p.waitForFunction(()=>!streamInput.pending&&
      (!!streamSelection.current?.data||!!streamSelection.current?.reason||dirty));
    if(when==='queued'){
      assert.ok(await p.evaluate(()=>downloads.length===1&&dirty&&pageHistory.pendingHistory().history.length===1&&
        exact('prior',downloads[0])));
      await k.press('Control+z');
      await p.waitForFunction(()=>!dirty&&!!streamSelection.current?.data);
    }else{
      // A delayed platform notification can arrive after the range read.
      await follow(false);
      assert.ok(await p.evaluate(()=>!downloads.length));
    }
    assert.ok(await p.evaluate(()=>!dirty&&!pageEdits.size&&!streamInput.pending&&
      !pageHistory.pendingHistory().history.length&&streamSelection.current?.span.direction==='backward'&&exact(null)),when);
    // A reload invalidates the file URL's worker even while WebKit is
    // fetching its script. Verify the old count before leaving this case.
    if(when!=='failed')await checkRestoredCount(p);
  }
});
console.log('Rejected cuts and delayed deleteByCut events leave queued text, original bytes and undo intact');
