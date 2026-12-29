import {test} from './browser.mjs';
import {pendingSelection} from './support/pending-input.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const select=pendingSelection(p,q);
  const typed='ABC<稿件>e\u0301🌿';
  for(const reason of ['clear','busy']){
    await select();
    await k.insertText(typed);await k.press('Control+s');
    assert.ok(await p.evaluate(()=>streamInput.pending&&!downloads.length&&!dirty));
    await p.evaluate(reason=>{
      if(reason==='clear')streamSelection.clear();
      else pageBusy=true;
      release();
    },reason);
    await p.waitForFunction(()=>!streamInput.pending);
    const panel=q('#stream-input-recovery');
    assert.equal(await panel.count(),1,'interrupted '+reason+' must expose the pending input');
    const box=panel.locator('textarea');
    assert.equal(await box.inputValue(),typed);
    assert.ok(await box.evaluate(e=>e.readOnly&&e.selectionStart===0&&e.selectionEnd===e.value.length));
    assert.ok(await p.evaluate(()=>!dirty&&!downloads.length&&!pageEdits.size&&exact(null)));
    await panel.locator('button').click();
    await panel.waitFor({state:'detached'});
    await p.evaluate(()=>{pageBusy=false;streamSelection.clear()});
    assert.equal(await panel.count(),0);
  }
  for(const action of ['Escape','Control+z']){
    await select();await k.insertText(typed);await k.press('Control+s');await k.press(action);
    await p.evaluate(()=>release());
    assert.equal(await q('#stream-input-recovery').count(),0,'explicit cancellation should not start recovery');
    assert.ok(await p.evaluate(()=>!streamInput.pending&&!dirty&&!downloads.length&&exact(null)));
  }
});
console.log('Unexpected selection teardown recovers queued text, explicit cancellation stays distinct and no stale save runs');
