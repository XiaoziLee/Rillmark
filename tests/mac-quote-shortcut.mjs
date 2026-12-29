import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,a,b=a)=>p.evaluate(({text,a,b})=>{
    loadFile({name:'范围.md',text});draw(a,b);
  },{text,a,b});
  const selected=()=>f.evaluate(t=>t.value.slice(t.selectionStart,t.selectionEnd));
  const menu=command=>p.evaluate(command=>rillNative({type:'menu',command}),command);
  const source=()=>p.evaluate(()=>state.text);
  for(const run of [()=>k.press('Meta+Alt+q'),()=>menu('quote'),
    ()=>f.dispatchEvent('keydown',{key:'œ',code:'KeyQ',metaKey:true,altKey:true})]){
    await open('早晨的光',1,3);await f.evaluate(t=>t.setSelectionRange(1,3,'backward'));
    await run();assert.equal(await source(),'> 早晨的光');assert.equal(await selected(),'晨的');
    await q('.inline-sheet blockquote').waitFor();
    await k.press('Meta+z');assert.equal(await source(),'早晨的光');assert.equal(await selected(),'晨的');
    await k.press('Meta+Shift+z');assert.equal(await selected(),'晨的');
    assert.equal(await f.evaluate(t=>t.selectionDirection),'backward');
    await run();assert.equal(await source(),'早晨的光');assert.equal(await selected(),'晨的');
  }
  await open('',0);await k.press('Meta+Alt+q');await k.insertText('晨光');
  await k.press('Enter');await k.insertText('晚霞');await k.press('Enter');await k.press('Enter');
  await k.insertText('正文');assert.equal(await source(),'> 晨光\n>\n> 晚霞\n\n正文');
  await open('甲\n乙\n丙',0,3);await k.press('Meta+Alt+q');
  assert.equal(await source(),'> 甲\n> 乙\n丙');
  await k.press('Meta+z');assert.equal(await selected(),'甲\n乙');
  await f.dispatchEvent('compositionstart');await k.press('Meta+Alt+q');
  await f.dispatchEvent('compositionend');assert.equal(await source(),'甲\n乙\n丙');
});
