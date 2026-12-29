import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await f.fill('左在路上右');
  const choose=async()=>{
    await f.evaluate(el=>el.setSelectionRange(5,5));
    await q('#view').click();await q('#phrases-open').click();
  };
  for(const how of ['button','escape','close']){
    await choose();
    const after=await p.evaluate(async how=>{
      const panel=document.querySelector('#phrases'),field=active.field;
      const closed=new Promise(resolve=>panel.addEventListener('close',resolve,{once:true}));
      if(how==='button')panel.querySelector('#phrase-done').click();
      else if(how==='escape'){
        if(panel.dispatchEvent(new Event('cancel',{cancelable:true})))panel.close();
      }else panel.close();
      // The user may already have focused and selected text between
      // dialog.close() and the browser's subsequent close event task.
      field.focus();field.setSelectionRange(1,4,'backward');
      await closed;
      return [field.selectionStart,field.selectionEnd,field.selectionDirection,field===document.activeElement];
    },how);
    assert.deepEqual(after,[1,4,'backward',true],how);
    await k.insertText('omw');assert.equal(await f.inputValue(),'左omw右');
    await k.press('Control+z');assert.equal(await f.inputValue(),'左在路上右');
  }
  await choose();await k.press('Escape');
  await q('#phrases').waitFor({state:'detached'});
  assert.deepEqual(await f.evaluate(el=>[el===document.activeElement,el.selectionEnd]),[true,5]);
});
console.log('An already changed selection takes precedence over a late phrase dialog close event');
