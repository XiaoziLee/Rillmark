import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  const source='|甲|乙|\n|---|---|\n|原单元格|保留|\n|下一行|左正文右|';
  await f.fill(source);await k.press('Escape');
  await q('td').first().click();
  const origin=q('.grid-editor input[data-row="1"][data-col="0"]');
  const chosen=q('.grid-editor input[data-row="2"][data-col="1"]');
  for(const how of ['size-cancel','size-escape','size-apply','menu-escape','menu-outside','menu-native']){
    await origin.evaluate(el=>{el.focus();el.setSelectionRange(1,3,'backward')});
    if(how.startsWith('menu'))await k.press('Shift+F10');
    else await q('.grid-size').click();
    const result=await p.evaluate(async how=>{
      const dialog=document.querySelector('dialog[open]');
      const closed=new Promise(resolve=>dialog.addEventListener('close',resolve,{once:true}));
      if(how.endsWith('escape')){
        if(dialog.dispatchEvent(new Event('cancel',{cancelable:true})))dialog.close();
      }else if(how==='menu-outside')dialog.dispatchEvent(new PointerEvent('pointerdown'));
      else if(how==='menu-native')dialog.close();
      else dialog.querySelector(how==='size-cancel'?'[type=button]':'[type=submit]').click();
      const el=document.querySelector('.grid-editor input[data-row="2"][data-col="1"]');
      el.focus();el.setSelectionRange(1,3,'backward');
      await closed;
      return [el===document.activeElement,el.selectionStart,el.selectionEnd,el.selectionDirection];
    },how);
    assert.deepEqual(result,[true,1,3,'backward'],how);
    const old=await p.evaluate(()=>state.text);
    await k.insertText('新');
    assert.equal(await chosen.inputValue(),'左新右',how);
    assert.equal(await origin.inputValue(),'原单元格',how);
    await k.press('Control+z');
    assert.equal(await p.evaluate(()=>state.text),old,how);
    if(!await origin.count())await q('td').first().click();
  }
});
console.log('Queued table dialog events cannot redirect a later cell edit, crop or undo');
