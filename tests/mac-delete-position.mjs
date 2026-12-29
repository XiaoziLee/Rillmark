import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const check=async(raw,at,dirtyState)=>assert.deepEqual(await f.evaluate(el=>[
    serialized(),active.start+el.selectionStart,active.start+el.selectionEnd,dirty]),[raw,at,at,dirtyState]);
  for(const one of ['字字字字','### 字字字字','> 字字字字','- [x] 字字字字','$$\nxxxx\n$$','$$x^2$$']){
    const text='\ufeff前\r\n\r\n'+one+'\n\n末',pos=3+one.search(/[x字]/);
    for(const dir of ['Delete','Backspace']){
      const origin=pos+Number(dir==='Backspace');
      await p.evaluate(({text,origin})=>{loadFile({name:'方向.md',text});draw(origin)},{text,origin});
      await k.press(dir);
      const after=text.replace(/[x字]/,'');
      await check(after,pos,true);await k.press('Meta+z');await check(text,origin,false);
      await k.press('Meta+Shift+z');await check(after,pos,true);
    }
  }
});
console.log('Mac native Delete and Backspace undo at their original positions, including repeated characters and math');
