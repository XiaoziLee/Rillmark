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
  const text='保留原文\n\n下一段',result='保留原文\n\n$$\n\n$$\n\n下一段';
  for(const run of [()=>k.press('Meta+Alt+b'),()=>menu('formula'),
    ()=>f.dispatchEvent('keydown',{key:'∫',code:'KeyB',metaKey:true,altKey:true})]){
    await open(text,1,3);
    await f.evaluate(t=>t.setSelectionRange(1,3,'backward'));
    await run();assert.equal(await source(),result);
    assert.equal(await f.evaluate(t=>t.selectionStart),3);
    await k.press('Meta+z');assert.equal(await source(),text);
    assert.equal(await selected(),'留原');assert.equal(await f.evaluate(t=>t.selectionDirection),'backward');
    await k.press('Meta+Shift+z');assert.equal(await source(),result);
    await k.insertText('x^2');assert.equal(await source(),result.replace('$$\n\n',()=>'$$\nx^2\n'));
    await q('math msup').first().waitFor();await k.press('Meta+Enter');
    await k.insertText('写');assert.ok((await source()).endsWith('\n\n写\n\n下一段'));
  }
  await open('',0);
  for(const flag of [{repeat:true},{isComposing:true},{ctrlKey:true}])
    await f.dispatchEvent('keydown',{key:'b',code:'KeyB',metaKey:true,altKey:true,...flag});
  assert.equal(await source(),'');
  await k.press('Meta+Alt+b');await k.insertText('E=mc^2');
  assert.equal(await source(),'$$\nE=mc^2\n$$');
  await p.evaluate(()=>localStorage.setItem('rillmark.shortcuts.v1',JSON.stringify({bold:'Mod+Alt+KeyB'})));
  await p.reload();await q('body[data-ready]').waitFor();
  await open('公式',0,2);await k.press('Meta+Alt+b');assert.equal(await source(),'**公式**');
});
