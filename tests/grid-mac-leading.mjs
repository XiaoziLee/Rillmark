import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const cell=q('.grid-editor input:focus');
  for(const mode of ['short','dense','fragment']){
    const rows=mode==='fragment'?620:2;
    const table='| Heading | Velocity |\r\n| --- | --- |\r\n'+'| Same | 月🌙\\|光 |\r\n'.repeat(rows);
    const body=table+(mode==='short'?'':'\r\n'+'Memo.\r\n\r\n'.repeat(4100));
    const exact=async(prefix='')=>assert.ok(await p.evaluate(({text,dirtyExpected})=>
      serialized()===text&&dirty===dirtyExpected,{text:'\ufeff'+prefix+body,dirtyExpected:!!prefix}));
    const start=async()=>{
      await p.evaluate(text=>loadFile({name:'First.md',text}),'\ufeff'+body);
      await k.press('Meta+Home');assert.equal(await cell.inputValue(),'Heading');
      assert.equal(await p.evaluate(()=>!!active.fragmentCell),mode==='fragment');
      await cell.evaluate(el=>el.setSelectionRange(1,4,'backward'));
    };
    const restored=async()=>{
      assert.deepEqual(await cell.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd,el.selectionDirection]),
        ['Heading',1,4,'backward']);
      await exact();
    };
    const above=async()=>{
      await k.press('ArrowUp');
      assert.deepEqual(await f.evaluate(el=>[el.value,document.activeElement===el,el.getBoundingClientRect().bottom<=
        paper.querySelector('table').getBoundingClientRect().top+1]),['',true,true]);
      await exact();
    };
    await start();
    for(const key of ['ArrowDown','Backspace','Delete']){
      await above();await k.press(key);await restored();
    }
    await above();await f.dispatchEvent('compositionstart');
    await f.evaluate(el=>{
      el.value='ri';el.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true}));
    });
    await exact();await f.fill('');await f.dispatchEvent('compositionend');await exact();
    await k.insertText('起点🌙');await exact('起点🌙\r\n\r\n');
    await k.press('Meta+z');await restored();
    await k.press('Meta+Shift+z');assert.equal(await f.inputValue(),'起点🌙');
    await k.insertText('末');await exact('起点🌙末\r\n\r\n');
    await start();await above();await k.press('Enter');await exact('\r\n\r\n');
    await k.press('Meta+z');await restored();
    for(const [prefix,selector] of [['### ','h3'],['> ','blockquote']]){
      await start();await above();await k.type(prefix);await k.insertText('起点');
      await k.press('Escape');await exact(prefix+'起点\r\n\r\n');
      assert.equal(await q('#paper '+selector).first().evaluate(el=>el.textContent.trim()),'起点');
      await q('#paper th').first().click();assert.equal(await cell.inputValue(),'Heading');
      await k.press('ArrowUp');assert.equal(await f.inputValue(),prefix+'起点');
      await exact(prefix+'起点\r\n\r\n');
    }
  }
},{width:780,height:530});
console.log('Mac Up at the first table opens a clean paragraph for typing, composition, headings or quotes and restores the exact header on undo');
