import {test} from './browser.mjs';
import {pendingSelection} from './support/pending-input.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(15000);
  const select=pendingSelection(p,q);
  const dispatch=(type,inputType,cancelable=false)=>p.evaluate(([type,inputType,cancelable])=>{
    const field=document.getElementById('stream-selection');
    const event=new InputEvent(type,{inputType,bubbles:true,cancelable,data:null});
    return field.dispatchEvent(event);
  },[type,inputType,cancelable]);
  const release=()=>p.evaluate(()=>release());
  const unchanged=()=>p.evaluate(()=>!dirty&&!downloads.length&&exact(null));
  async function verify(value){
    await p.waitForFunction(()=>dirty&&!streamInput.pending&&downloads.length===1);
    assert.ok(await p.evaluate(async value=>await exact(value)&&await exact(value,downloads[0]),value));
    await k.press('Control+z');
    await p.waitForFunction(()=>!dirty&&!!streamSelection.current?.data);
    assert.ok(await p.evaluate(()=>exact(null)));
    await k.press('Control+Shift+z');
    await p.waitForFunction(()=>dirty);
    assert.ok(await p.evaluate(value=>exact(value),value));
  }
  // Virtual keyboards can supply no keydown and a null data payload.
  await select();
  assert.equal(await dispatch('beforeinput','insertLineBreak',true),false);
  await k.insertText('乙');
  await k.press('Control+s');await release();
  await verify('\r\n乙');

  for(const type of ['insertParagraph','insertLineBreak']){
    await select(true);
    await k.insertText('前');
    assert.ok(await dispatch('beforeinput',type));
    await k.press('Control+s');await release();
    await p.waitForFunction(()=>!!streamSelection.current?.data||dirty);
    assert.ok(await unchanged());
    await dispatch('input',type);
    await verify('前\r\n');
  }
  // A first proposal with a deferred save can still be cancelled. A late
  // confirmation must not replace even a different selection in this sink.
  await select();await dispatch('beforeinput','insertLineBreak');
  await k.press('Control+s');await k.press('Control+z');
  await release();await p.waitForFunction(()=>!!streamSelection.current?.data);
  await p.evaluate(()=>streamSelection.select({page:0,offset:0},{page:0,offset:1}));
  await dispatch('input','insertLineBreak');
  assert.ok(await unchanged());

  await select();await dispatch('input','insertParagraph');
  await k.press('Control+s');await release();
  await verify('\r\n');
});
console.log('Keyboard-free line breaks wait for confirmation, retain CRLF and round-trip through save and history');
