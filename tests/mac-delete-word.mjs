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
  for(const [text,caret,expected] of [
    ['### 光速',5,'### '],['- [x] done',8,'- [x] '],['> a\n>\n> slow',10,'> a\n>\n> '],
    ['one one one',5,'one one'],['编辑文稿，清晨散步。',1,'文稿，清晨散步。'],
    ['go 👩‍💻 now',5,'go now'],['前 _light_ 后',5,'前 __ 后'],
    ['前 [光速](光速.md) 后',4,'前 [](光速.md) 后'],
    ['~~~js\nlet speed\n~~~',12,'~~~js\nlet\n~~~'],
    ['$$\nx=sample\n$$',7,'$$\nx=\n$$']
  ]){
    await open(text,caret);
    await k.press('Meta+Shift+d');assert.equal(await source(),expected,text);
    await k.press('Meta+z');assert.equal(await source(),text);
    assert.equal(await p.evaluate(()=>active.start+active.field.selectionStart),caret);
    await k.press('Meta+Shift+z');assert.equal(await source(),expected);
  }
  await open('甲 test 下一句',2,6);
  await menu('delete-word');assert.equal(await source(),'甲 下一句');
  await menu('undo');assert.equal(await selected(),'test');
  await f.dispatchEvent('compositionstart');await menu('delete-word');await k.press('Meta+Shift+d');
  await f.dispatchEvent('compositionend');assert.equal(await source(),'甲 test 下一句');
  await f.dispatchEvent('keydown',{metaKey:true,shiftKey:true,repeat:true,key:'D',code:'KeyD'});
  assert.equal(await source(),'甲 test 下一句');
  await p.evaluate(()=>localStorage.setItem('rillmark.shortcuts.v1',JSON.stringify({italic:'Mod+Shift+KeyD'})));
  await p.reload();await q('body[data-ready]').waitFor();
  await open('a test b',2,6);await k.press('Meta+Shift+d');
  assert.equal(await source(),'a *test* b');
});
