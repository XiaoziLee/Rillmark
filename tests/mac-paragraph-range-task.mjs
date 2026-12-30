import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  for(const dense of [false,true])for(const back of [false,true]){
    const text='### River\n\n- [ ] **apples**\n- [x] pears\n\n> Water below'+
      (dense?'\n\nAfter'.repeat(3600):'');
    const a=text.indexOf('River')+2,b=text.indexOf('below')+2;
    const dir=back?'backward':'forward',modified=text.replace('[x] pears','[ ] pears');
    await p.evaluate(({text,dir,a,b})=>{
      loadFile({name:'Selection.md',text});draw(a,b,{keepRange:true,direction:dir});
      active.field.setSelectionRange(a-active.start,b-active.start,dir);
    },{text,dir,a,b});
    const check=async changed=>{
      assert.ok(await p.evaluate(s=>serialized()===s,changed?modified:text));
      assert.deepEqual(await f.evaluate(el=>[active.start+el.selectionStart,active.start+el.selectionEnd,
        el.selectionDirection,document.activeElement===el,
        active.node.querySelector('h3')?.textContent,active.node.querySelector('blockquote')?.textContent,
        Array.from(active.node.querySelectorAll('.mac-live-task'),box=>box.checked)]),
        [a,b,dir,true,'River','Water below',[false,!changed]]);
    };
    await check(false);
    await q('.mac-live-task').nth(1).click();await check(true);
    await k.press('Meta+z');await check(false);
    await k.press('Meta+Shift+z');await check(true);
    await k.insertText('水');assert.ok(await p.evaluate(s=>serialized()===s,modified.slice(0,a)+'水'+modified.slice(b)));
    await k.press('Meta+z');await check(true);
  }
},{width:820,height:750});
console.log('Checking a selected task preserves its Mac paragraph range, local typography and both history directions');
