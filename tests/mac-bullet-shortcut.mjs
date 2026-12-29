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
  const text='树影\n云彩';
  for(const run of [()=>k.press('Meta+Alt+u'),()=>menu('bullets'),()=>k.press('Meta+Shift+8')]){
    await open(text,0,5);await run();assert.equal(await source(),'- 树影\n- 云彩');
    assert.equal(await selected(),'树影\n- 云彩');
    await k.press('Meta+z');assert.equal(await selected(),text);
    await k.press('Meta+Shift+z');await run();assert.equal(await source(),text);
  }
  await open('',0);await k.press('Meta+Alt+u');await k.insertText('晨光');
  await k.press('Enter');await k.insertText('晚霞');await k.press('Tab');
  assert.equal(await source(),'- 晨光\n  - 晚霞');
  await k.press('Shift+Tab');await k.press('Enter');await k.press('Enter');
  await k.insertText('正文');assert.equal(await source(),'- 晨光\n- 晚霞\n\n正文');
  await open('留在原文',0,4);
  for(const flag of [{repeat:true},{isComposing:true},{key:'Dead'},{ctrlKey:true}])
    await f.dispatchEvent('keydown',{key:'u',code:'KeyU',metaKey:true,altKey:true,...flag});
  assert.equal(await source(),'留在原文');
  await k.press('Meta+u');assert.equal(await source(),'<u>留在原文</u>');
});
