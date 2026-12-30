import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCells} from './helpers/mac-cells.mjs';

await test(async(p,k,f,q)=>{
  const {cell,select,expect,open,menu}=await macCells(p,k,q);
  for(const mode of ['short','dense','fragment','paged']){
    const word='天🌙|空',raw='天🌙\\|空';
    const check=await open(mode,'前'+raw+'后');
    for(const [key,action,left,right,tag] of [
      ['Meta+b','bold','**','**','strong'],['Meta+i','italic','*','*','em'],
      ['Meta+u','underline','<u>','</u>','u'],['Meta+Shift+x','strike','~~','~~','del'],
      ['Meta+Shift+h','mark','<mark>','</mark>','mark'],['Meta+Shift+Backquote','code','\x60','\x60','code']
    ]){
      const start=1+left.length,end=start+word.length,old='前'+word+'后',changed='前'+left+word+right+'后';
      await select(1,6);await k.press(key);
      await expect(changed,start,end,'backward');await check('前'+left+raw+right+'后');
      await k.press('Meta+z');await expect(old,1,6,'backward');await check('前'+raw+'后');
      await k.press('Meta+Shift+z');await expect(changed,start,end,'backward');
      await k.press('Shift+Tab');
      assert.equal(await q('#paper tbody tr').last().locator('td').last().locator(tag).textContent(),word);
      await k.press('Tab');await select(start,end);await menu(action);
      await expect(old,1,6,'backward');await check('前'+raw+'后');
    }
    const rich=await open(mode,'雨<BR/>天🌙\\|空<br />雪');
    await select(2,7);await menu('bold');await expect('雨\n**天🌙|空**\n雪',4,9,'backward');
    await rich('雨<BR/>**天🌙\\|空**<br />雪');
    await k.press('Meta+Backslash');await expect('雨\n天🌙|空\n雪',2,7,'backward');
    await rich('雨<BR/>天🌙\\|空<br />雪');
    await menu('undo');await expect('雨\n**天🌙|空**\n雪',4,9,'backward');
    await k.insertText('清');await rich('雨<BR/>**清**<br />雪');
    await menu('undo');await expect('雨\n**天🌙|空**\n雪',4,9,'backward');
  }
  const check=await open('short','AB');
  await select(0,2);
  await cell.evaluate(el=>{
    const press=(extra={})=>el.dispatchEvent(new KeyboardEvent('keydown',{
      bubbles:true,cancelable:true,key:'b',code:'KeyB',metaKey:true,...extra
    }));
    press({isComposing:true});press({repeat:true});press({cancelable:false});
    el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
    press();runMenu('italic');
    el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));
    const old=state.readOnly;state.readOnly=true;press();runMenu('bold');state.readOnly=old;
  });
  await check('AB');
  await p.evaluate(()=>format('bold'));await check('**AB**');
  await k.press('Control+Shift+Backquote');await check('**~~AB~~**');
  await p.addInitScript(()=>localStorage.setItem('rillmark.shortcuts.v1',JSON.stringify({bold:'F6'})));
  await p.reload();await q('body[data-ready]').waitFor();
  const remap=await open('short','AB');
  await select(0,2);await k.press('Meta+b');await remap('AB');
  await k.press('F6');await remap('**AB**');
  await k.press('F6');await remap('AB');
  const cross=await open('short','晴<BR/>暖');
  await select(0,3);await menu('code');await cross('\x60晴<BR/>暖\x60');
  await expect('\x60晴<BR/>暖\x60',1,8,'backward');
  await menu('code');await expect('晴\n暖',0,3,'backward');await cross('晴<BR/>暖');
});
console.log('Mac selected-cell formats use the real cell writer and restore Unicode selection, spelling and direction');
