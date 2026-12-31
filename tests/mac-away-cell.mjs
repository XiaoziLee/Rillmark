import {macCellFile} from './helpers/mac-cell-file.mjs';
import {startPreedit} from './helpers/preedit.mjs';
import {test} from './browser.mjs';
import assert from 'node:assert/strict';

for(const fragment of [false,true])for(const lines of [false,true])await test(async(p,k,f,q)=>{
  const {cell,prefix,away,edit}=await macCellFile(p,q,fragment,lines);
  const selected=async()=>{
    await cell.waitFor();
    assert.deepEqual(await cell.evaluate(t=>[t.value,t.selectionStart,t.selectionEnd,t.selectionDirection,
      t.dataset.col,!!flow.parkedField,dirty]),[prefix+'v1',prefix.length,prefix.length+2,'backward','1',false,false]);
  };
  const menu=command=>p.evaluate(command=>rillNative({type:'menu',command}),command);
  await cell.evaluate((t,a)=>t.setSelectionRange(a,a+2,'backward'),prefix.length);
  for(const via of ['thumb','wheel','wheel']){
    await away(via);await menu('jump-selection');await selected();
  }
  await away();
  await k.insertText('山🌙|河');
  await edit('v1','山🌙\\|河');
  assert.ok(await cell.evaluate(t=>{
    const view=scrollPane.getBoundingClientRect(),r=t.getBoundingClientRect();
    return cellOwner===t&&r.top>=view.top&&r.bottom<=view.bottom;
  }));
  await away();await k.press('Meta+z');await selected();
  await away('thumb');await menu('redo');await edit('v1','山🌙\\|河');
  await away();await menu('undo');await selected();

  const ime=await startPreedit(p);
  await away();await ime.compose('jian');await ime.compose('');await selected();
  await away('thumb');await ime.compose('jian');await ime.commit('见🌙');
  await edit('v1','见🌙');
  await away();await k.press('Backspace');await edit('v1','见');
  await k.press('Meta+z');await edit('v1','见🌙');
  await k.press('Meta+z');await selected();
  await away();await k.press('Tab');
  assert.equal(await cell.inputValue(),'t1');
  assert.ok(await p.evaluate(()=>!dirty&&pageEdits.size===0));
});
console.log('Offscreen Mac cells retain the exact row, decoded selection, IME, escaped pipes, history and Tab focus');
