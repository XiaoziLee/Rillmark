import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.sent=[];window.ipc={postMessage:raw=>sent.push(JSON.parse(raw).op)}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,a,b=a)=>p.evaluate(({text,a,b})=>{
    loadFile({name:'范围.md',text});draw(a,b);
  },{text,a,b});
  const selected=()=>f.evaluate(t=>t.value.slice(t.selectionStart,t.selectionEnd));
  const menu=command=>p.evaluate(command=>rillNative({type:'menu',command}),command);
  const source=()=>p.evaluate(()=>state.text);
  const text='甲\n乙\n丙';
  for(const run of [()=>k.press('Meta+Alt+o'),()=>menu('numbers'),
    ()=>f.dispatchEvent('keydown',{key:'ø',code:'KeyO',metaKey:true,altKey:true})]){
    await open(text,0,5);await f.evaluate(t=>t.setSelectionRange(0,5,'backward'));
    await run();assert.equal(await source(),'1. 甲\n2. 乙\n3. 丙');
    assert.equal(await selected(),'甲\n2. 乙\n3. 丙');
    assert.ok(await p.evaluate(()=>!switching&&!sent.includes('open')));
    await k.press('Meta+z');assert.equal(await selected(),text);
    assert.equal(await f.evaluate(t=>t.selectionDirection),'backward');
    await k.press('Meta+Shift+z');await run();assert.equal(await source(),text);
  }
  await open('',0);await k.press('Meta+Alt+o');await k.insertText('晨光');
  await k.press('Enter');await k.insertText('晚霞');await k.press('Enter');await k.press('Enter');
  await k.insertText('正文');assert.equal(await source(),'1. 晨光\n2. 晚霞\n\n正文');
  await p.evaluate(()=>localStorage.setItem('rillmark.shortcuts.v1',JSON.stringify({bold:'Mod+Alt+KeyO'})));
  await p.reload();await q('body[data-ready]').waitFor();
  await open('自定义',0,3);await k.press('Meta+Alt+o');assert.equal(await source(),'**自定义**');
  assert.ok(await p.evaluate(()=>!switching&&!sent.includes('open')));
  await open('原文',1);await k.press('Meta+o');assert.ok(await p.evaluate(()=>sent.includes('open')));
});
