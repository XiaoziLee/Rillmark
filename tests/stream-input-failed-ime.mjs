import {test} from './browser.mjs';
import {pendingSelection} from './support/pending-input.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const select=pendingSelection(p,q);
  // This is the first input after choosing an unmounted range. There is
  // no preceding committed character to create a pending replacement.
  await select();
  const event=(name,data)=>p.evaluate(([name,data])=>document.activeElement.dispatchEvent(
    new CompositionEvent(name,{bubbles:true,data})),[name,data]);
  await event('compositionstart','shou');
  await p.evaluate(()=>{window.failRead=true;release()});
  await p.waitForFunction(()=>!!streamSelection.current?.reason);
  assert.ok(await p.evaluate(()=>composing&&!streamInput.pending&&!dirty));
  assert.equal(await q('#stream-input-recovery').count(),0);
  const value='首批选词🌿';
  await event('compositionend',value);
  const panel=q('#stream-input-recovery');
  assert.equal(await panel.count(),1,'a late IME commit still needs a recoverable copy');
  await p.evaluate(data=>document.getElementById('stream-selection').dispatchEvent(
    new InputEvent('input',{bubbles:true,inputType:'insertCompositionText',data})),value);
  assert.equal(await panel.count(),1,'the same composition may not create a second dialog');
  assert.equal(await panel.locator('textarea').inputValue(),value);
  assert.ok(await p.evaluate(()=>!composing&&!streamInput.pending&&!dirty&&!downloads.length&&exact(null)));
  await panel.locator('button').last().click();
  await panel.waitFor({state:'detached'});

  await select();
  await p.evaluate(()=>{window.failRead=true;release()});
  await p.waitForFunction(()=>!!streamSelection.current?.reason);
  await k.insertText('再次尝试');
  assert.equal(await panel.locator('textarea').inputValue(),'再次尝试');
  assert.ok(await p.evaluate(()=>!dirty&&!downloads.length&&exact(null)));
});
console.log('A failed remote selection never swallows the first committed IME candidate or text event');
