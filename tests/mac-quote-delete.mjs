import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,at)=>p.evaluate(({text,at})=>{loadFile({name:'引文.md',text});draw(at)},{text,at});
  const check=async(text,at,changed=true)=>assert.deepEqual(await f.evaluate(el=>[
    serialized(),active.start+el.selectionStart,el===document.activeElement,dirty]),[text,at,true,changed]);
  for(const [left,gap,rest] of [
    ['> 晨','\n>\n> ','午\n>\n> 夜'],
    ['> 甲🌜','\n> ','乙\n>\n> 丙'],
    ['> 2 >','\n>\n> ','**答案**'],
    ['> 原文\n>\n> > 甲','\n> >\n> > ','乙\n>\n> 返回'],
  ]){
    const at=left.length,source=left+gap+rest;
    await open(source,at);await k.press('Delete');await check(left+rest,at);
    await k.press('Meta+z');await check(source,at,false);
    await k.press('Meta+Shift+z');await check(left+rest,at);
    await k.insertText('接');await check(left+'接'+rest,at+1);
  }
  await open('\ufeff> 晨\r\n>\r\n> 午\n>\n> 夜',3);
  await f.evaluate(el=>el.dispatchEvent(new InputEvent('beforeinput',{inputType:'deleteContentForward',cancelable:true,bubbles:true})));
  await check('\ufeff> 晨午\n>\n> 夜',3);
  await k.press('Meta+z');await check('\ufeff> 晨\r\n>\r\n> 午\n>\n> 夜',3,false);
  await open('> 晨\n>\n> > 早',3);await k.press('Delete');await check('> 晨\n>\n> > 早',3,false);
});
console.log('Forward Delete joins one Mac quote line or paragraph and leaves other quote levels, caret and mixed line endings intact');
