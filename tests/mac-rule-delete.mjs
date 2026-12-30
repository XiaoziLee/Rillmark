import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,at)=>p.evaluate(({text,at})=>{loadFile({name:'Lines.md',text});draw(at)},{text,at});
  const check=async(text,at,changed)=>assert.deepEqual(await p.evaluate(()=>[
    serialized(),active.start+active.field.selectionStart,active.field===document.activeElement,dirty]),[text,at,true,changed]);
  const left='河🌱',right='🌙岸';
  for(const rule of ['---','***','___',' * * * ', '- - -']){
    for(const tail of ['','\r\n\r\n'+'留在原处。\r\n\r\n'.repeat(2600)]){
      const header='\ufeff'+left+'\r\n\r\n',text=header+rule+'\n\n'+right+tail;
      const start=left.length+2+rule.length+2;
      await open(text,start);await k.press('Backspace');
      const kept=header+right+tail;
      await check(kept,left.length+2,true);
      await k.press('Meta+z');await check(text,start,false);
      await k.press('Meta+Shift+z');await check(kept,left.length+2,true);
      await k.insertText('X');await check(header+'X'+right+tail,left.length+3,true);

      await open(text,left.length);await k.press('Delete');
      await check('\ufeff'+left+right+tail,left.length,true);
      await k.press('Meta+z');await check(text,left.length,false);
      await k.press('Meta+Shift+z');await check('\ufeff'+left+right+tail,left.length,true);
    }
  }
  const begin='***\n\nEnd';
  await open(begin,5);await k.press('Backspace');await check('End',0,true);
  await k.press('Meta+z');await check(begin,5,false);
  await open('River\n\n',7);await k.type('---');await k.press('Enter');
  assert.equal(await q('#paper hr').count(),1);
  await k.press('Backspace');await k.insertText('End');await check('River\n\nEnd',10,true);
  for(const next of ['### End','> text','- item','[toc]','~~~\nx\n~~~']){
    const text='River\n\n---\n\n'+next;
    await open(text,5);await k.press('Delete');await check('River\n\n'+next,5,true);
    await k.press('Meta+z');await check(text,5,false);
  }
  await open('River\n\n---\n\nEnd',12);
  await f.evaluate(el=>el.dispatchEvent(new InputEvent('beforeinput',{
    bubbles:true,cancelable:true,inputType:'deleteContentBackward'})));
  await check('River\n\nEnd',7,true);
  await k.press('Meta+z');await k.press('Meta+/');await k.press('Backspace');
  assert.equal(await f.inputValue(),'River\n\n---\nEnd');
});
console.log('Mac Backspace removes a divider, forward Delete joins prose, structured neighbors and mixed endings survive undo');
