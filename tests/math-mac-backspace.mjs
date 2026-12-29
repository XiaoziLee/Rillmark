import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const before='前段\n\n$$\nE=mc^2\n',after='a\n$$\n\n后段';
  const open=prefix=>p.evaluate(({text,pos})=>{loadFile({name:'退格.md',text});draw(pos)},
    {text:before+prefix+after,pos:before.length+prefix.length});
  const check=async(prefix,changed=true)=>assert.deepEqual(await f.evaluate(el=>[
    serialized(),active.start+el.selectionStart,el===document.activeElement,dirty]),
    [before+prefix+after,before.length+prefix.length,true,changed]);
  for(const [a,b] of [['  ',''],['    ','  '],['   ','  '],['\t  ','\t'],['x  ','x '],['甲🌙  ','甲🌙 ']]){
    await open(a);await k.press('Backspace');await check(b);
    await k.press('Meta+z');await check(a,false);
    await k.press('Meta+Shift+z');await check(b);
  }
  const fire=(type,ime=false)=>f.evaluate((el,[inputType,isComposing])=>el.dispatchEvent(
    new InputEvent('beforeinput',{inputType,bubbles:true,cancelable:true,isComposing})),[type,ime]);
  await open('  ');
  assert.ok(await fire('deleteContentBackward',true));
  assert.ok(await fire('deleteWordBackward'));await check('  ',false);
  assert.equal(await fire('deleteContentBackward'),false);await check('');
  await k.press('Meta+z');await check('  ',false);
  await k.press('Shift+ArrowLeft');await k.press('Backspace');await check(' ');
});
console.log('Mac formula Backspace removes one leading step, leaves prose spaces and respects IME and selected characters');
