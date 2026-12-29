import {test} from './browser.mjs';
import {pendingSelection} from './support/pending-input.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(15000);
  const select=pendingSelection(p,q);
  const dispatch=(type,inputType)=>p.evaluate(([type,inputType])=>{
    const field=document.getElementById('stream-selection');
    if(!field)throw Error('selection retired before deletion was confirmed');
    return field.dispatchEvent(new InputEvent(type,{inputType,bubbles:true,cancelable:false}));
  },[type,inputType]);
  const release=()=>p.evaluate(()=>release());
  const back='deleteContentBackward',forward='deleteContentForward';
  for(const [type,prior,expected] of [[forward,'',''],[back,'先👩🏽‍💻','先']]){
    await select(!!prior);
    if(prior)await k.insertText(prior);
    await dispatch('beforeinput',type);
    await k.press('Control+s');
    await release();
    await p.waitForFunction(()=>!!streamSelection.current?.data||dirty);
    assert.ok(await p.evaluate(()=>streamInput.pending&&!dirty&&!downloads.length&&exact(null)),
      'a noncancelable deletion cannot commit from beforeinput alone');
    // A delayed delete aimed at another edit cannot confirm this one.
    await dispatch('input',type===back?forward:back);
    assert.ok(await p.evaluate(()=>streamInput.pending&&!dirty&&!downloads.length&&exact(null)));
    await dispatch('input',type);
    await p.waitForFunction(()=>dirty&&!streamInput.pending&&downloads.length===1);
    assert.ok(await p.evaluate(async value=>await exact(value)&&await exact(value,downloads[0]),expected));
    await k.press('Control+z');
    await p.waitForFunction(()=>!dirty&&!!streamSelection.current?.data);
    assert.ok(await p.evaluate(()=>exact(null)));
    await k.press('Control+Shift+z');await p.waitForFunction(()=>dirty);
    assert.ok(await p.evaluate(value=>exact(value),expected));
  }
  await select();
  await dispatch('beforeinput','insertText');await release();
  await p.waitForFunction(()=>!!streamSelection.current?.data);
  await dispatch('input',forward);
  assert.ok(await p.evaluate(()=>streamInput.pending&&!dirty&&!downloads.length&&exact(null)));
  await k.press('Control+z');

  // If the original range was already fetched, an unconfirmed delete
  // must not modify it, nor follow a reused sink after explicit undo.
  await select();await release();
  await p.waitForFunction(()=>!!streamSelection.current?.data);
  await dispatch('beforeinput',back);await k.press('Control+s');
  await k.press('Control+z');
  await p.evaluate(()=>streamSelection.select({page:0,offset:0},{page:0,offset:1}));
  await dispatch('input',back);
  assert.ok(await p.evaluate(()=>!dirty&&!streamInput.pending&&!downloads.length&&exact(null)));
});
console.log('Delayed forward delete and grapheme backspace wait for confirmation before saving or changing history');
