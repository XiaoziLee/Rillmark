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
  for(const [key,action,left,right] of [
    ['Control+Shift+Backquote','strike','~~','~~'],['Meta+Shift+x','strike','~~','~~'],
    ['Meta+b','bold','**','**'],['Meta+i','italic','*','*'],['Meta+u','underline','<u>','</u>'],
    ['Meta+Shift+h','mark','<mark>','</mark>']
  ]){
    const word='光🪐影',text='前'+word+'后',marked='前'+left+word+right+'后';
    await open(text,1,5);await f.evaluate(t=>t.setSelectionRange(1,5,'backward'));
    await k.press(key);assert.equal(await source(),marked,key);assert.equal(await selected(),word);
    await k.press('Meta+z');assert.equal(await source(),text);assert.equal(await selected(),word);
    assert.equal(await f.evaluate(t=>t.selectionDirection),'backward');
    await k.press('Meta+Shift+z');assert.equal(await source(),marked);assert.equal(await selected(),word);
    assert.equal(await f.evaluate(t=>t.selectionDirection),'backward');
    await menu(action);assert.equal(await source(),text);assert.equal(await selected(),word);
  }
  await open('今天看到日出',5);await menu('strike');
  await k.insertText('晨');assert.equal(await source(),'~~今天看到日晨出~~');
  await menu('strike');assert.equal(await source(),'今天看到日晨出');
  assert.equal(await f.evaluate(t=>t.selectionStart),6);
  await open('修改 light 这一个词',5);await k.press('Meta+d');
  await k.press('Control+Shift+Backquote');await k.press('Escape');
  assert.equal(await q('#paper del').textContent(),'light');
  await menu('undo');assert.equal(await selected(),'light');
  await k.insertText('shadow');assert.equal(await source(),'修改 shadow 这一个词');
});
