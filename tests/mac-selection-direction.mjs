import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await p.waitForSelector('body[data-ready]');
  const selection=()=>f.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd,el.selectionDirection]);
  for(const direction of ['forward','backward']){
    await p.evaluate(direction=>{
      rillNative({type:'opened',text:'甲🪐乙',documentId:32,name:'撤销.md'});
      draw(1,3);active.field.setSelectionRange(1,3,direction);
    },direction);
    await k.type('x');
    assert.equal(await f.inputValue(),'甲x乙');
    await k.press('Meta+z');
    assert.deepEqual(await selection(),['甲🪐乙',1,3,direction]);
    await k.press('Meta+Shift+z');
    assert.deepEqual((await selection()).slice(0,3),['甲x乙',2,2]);
    const collapsed=await selection();
    await p.evaluate(()=>editCommands.orient('forward'));
    assert.deepEqual(await selection(),collapsed);
  }
});
console.log('Mac undo retains the anchor of forward and backward replacements without reorienting a caret');
