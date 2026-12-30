import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=text=>p.evaluate(text=>loadFile({name:'River.md',text}),text);
  const check=async(value,a,b=a)=>assert.deepEqual(await f.evaluate(el=>[
    el.value,el.selectionStart,el.selectionEnd,el===document.activeElement]),[value,a,b,true]);
  const raw=async text=>assert.equal(await p.evaluate(()=>serialized()),text);
  const line=q('#paper .mac-rule-selected hr');
  for(const tail of ['','\n\n'+'Far away\n\n'.repeat(2600)]){
    const left='June🌙',right='River',marker='* * *',prefix=left+'\r\n\r\n',suffix='\n\n'+right+tail;
    const text=prefix+marker+suffix;
    const picked=async()=>{
      await check(marker,0,marker.length);await raw(text);
      assert.equal(await line.count(),1);
      assert.ok(await line.evaluate(el=>parseFloat(getComputedStyle(el).outlineWidth)>=1));
      assert.equal(await p.evaluate(()=>dirty),false);
    };
    await open(text);
    const hr=q('#paper hr').first(),before=await hr.boundingBox();
    await hr.click();await picked();
    const after=await line.boundingBox();
    assert.ok(Math.abs(after.y-before.y)<1);
    await k.press('ArrowRight');await check(right,0);
    await k.press('ArrowLeft');await picked();
    await k.press('ArrowLeft');await check(left,left.length);
    await k.press('ArrowRight');await picked();
    await k.press('ArrowDown');await check(right,0);
    await k.press('ArrowUp');await picked();
    await k.insertText('涟漪');await check('涟漪',2);await raw(prefix+'涟漪'+suffix);
    assert.equal(await line.count(),0);
    await k.press('Meta+z');await picked();
    await k.press('Meta+Shift+z');await raw(prefix+'涟漪'+suffix);
    await k.press('Meta+z');await picked();
    for(const key of ['Backspace','Delete','Enter']){
      await k.press(key);await check('',0);await raw(prefix+suffix);
      await k.insertText('X');await raw(prefix+'X'+suffix);
      await k.press('Meta+z');await check('',0);
      await k.press('Meta+z');await picked();
    }
    await k.press('Meta+/');await check(text.replaceAll('\r\n','\n'),left.length+2,left.length+2+marker.length);
    await k.press('Meta+/');await picked();await k.press('Escape');
    await raw(text);assert.equal(await line.count(),0);
  }
  // Partial source ranges and the initial caret must never select a whole rule.
  await open('***\n\nEnd');await p.evaluate(()=>draw(0));await check('***',0);
  await p.evaluate(()=>draw(1,2,{keepRange:true}));await check('***',1,2);
  assert.equal(await line.count(),0);
  await k.insertText('x');await raw('*x*\n\nEnd');
});
console.log('Mac divider focus, replacement, arrows, empty paragraph, source ranges and reversible edits');
