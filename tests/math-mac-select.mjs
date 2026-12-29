import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const text=()=>p.evaluate(()=>serialized());
  const open=(text,i)=>p.evaluate(({text,i})=>{loadFile({name:'公式.md',text});draw(i)},{text,i});
  const selected=()=>f.evaluate(t=>t.value.slice(t.selectionStart,t.selectionEnd));
  for(const [l,r,body] of [['$$\n','\n$$','E=mc^2'],['$$','$$','x^2'],['\\[\n','\n\\]','x +\n y'],['~~~ math\n','\n~~~','\\text{例子}'],['$$\n','\n$$','']]){
    const pre='前言🙂\n\n'+l,post=r+'\n\n末段',source=pre+body+post;
    await open(source,pre.length);
    await k.press('Meta+a');assert.equal(await selected(),body);
    await p.evaluate(()=>runMenu('select-all'));assert.equal(await selected(),body);
    assert.equal(await text(),source);assert.equal(await p.evaluate(()=>dirty),false);
    await k.insertText('z^2');assert.equal(await text(),pre+'z^2'+post);
    assert.equal(await q('.equation-preview msup').count(),1);
    await k.press('Meta+z');assert.equal(await text(),source);assert.equal(await selected(),body);
    await k.press('Meta+Shift+z');assert.equal(await text(),pre+'z^2'+post);
  }
  const source='甲\n\n$$x^2$$\n\n乙';
  await open(source,5);await k.press('Meta+/');await k.press('Meta+a');
  assert.equal(await selected(),source);
  await k.press('Meta+/');await p.evaluate(()=>window.__rillMac=false);
  await open(source,5);await k.press('Meta+a');assert.equal(await selected(),'$$x^2$$');
});
console.log('Mac formula Select All and the native menu preserve delimiters across replace, undo, redo and empty input');
