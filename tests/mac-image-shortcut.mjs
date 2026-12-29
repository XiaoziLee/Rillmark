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
  const box=q('#image-address'),path=box.locator('[name=path]'),alt=box.locator('[name=alt]');
  const text='甲月亮🌘乙';
  await open(text,1,5);await f.evaluate(t=>t.setSelectionRange(1,5,'backward'));
  await k.press('Meta+Control+i');await box.waitFor();
  assert.equal(await alt.inputValue(),'月亮🌘');assert.equal(await path.inputValue(),'');
  await k.press('Escape');await box.waitFor({state:'detached'});
  assert.equal(await selected(),'月亮🌘');assert.equal(await f.evaluate(t=>t.selectionDirection),'backward');
  await menu('insert-image-link');await path.fill('./照片/下弦 月.png');await k.press('Enter');
  await box.waitFor({state:'detached'});
  const image='甲![月亮🌘](./照片/下弦%20月.png)乙';
  assert.equal(await source(),image);
  await k.press('Meta+z');assert.equal(await source(),text);assert.equal(await selected(),'月亮🌘');
  await k.press('Meta+Shift+z');assert.equal(await source(),image);
  await k.insertText('图');assert.equal(await source(),image.replace('乙','图乙'));
  await open('小图.png',0,6);await k.press('Meta+Control+i');
  assert.equal(await path.inputValue(),'小图.png');
  assert.equal(await alt.evaluate(t=>t===document.activeElement),true);
  await k.press('Escape');await box.waitFor({state:'detached'});
  await k.press('Meta+i');assert.equal(await source(),'*小图.png*');
});
