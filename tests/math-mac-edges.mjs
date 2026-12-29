import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,pos)=>p.evaluate(({text,pos})=>{loadFile({name:'公式.md',text});draw(pos)},{text,pos});
  const check=async(text,at,changed=false)=>assert.deepEqual(await f.evaluate(el=>[
    serialized(),active.start+el.selectionStart,el===document.activeElement,dirty]),[text,at,true,changed]);
  const pre='前段\n\n',tail='\n\n末段';
  for(const [l,r] of [['$$\n','\n$$'],['$$','$$'],['\\[\n','\n\\]'],['~~~ math\n','\n~~~']]){
    const body='E=mc^2',text=pre+l+body+r+tail;
    const a=pre.length+l.length,b=a+body.length;
    await open(text,a);await k.press('Backspace');await check(text,a);
    await f.evaluate(el=>el.dispatchEvent(new InputEvent('beforeinput',{inputType:'deleteWordBackward',bubbles:true,cancelable:true})));
    await check(text,a);
    await k.press('Delete');await check(text.replace('E=','='),a,true);
    await k.press('Meta+z');await check(text,a);
    await open(text,b);await k.press('Delete');await check(text,b);
    await k.press('Backspace');await check(text.replace('^2','^'),b-1,true);
    await k.press('Meta+z');await check(text,b);
  }
  for(const [l,r] of [['$$','$$'],['\\[','\\]']]){
    const text=pre+l+'\n\n'+r+tail;
    await open(text,7);await k.press('Backspace');await check(pre+tail,4,true);
    await k.press('Meta+z');await check(text,7);
    assert.equal(await q('.mac-equation').count(),1);
    await k.press('Meta+Shift+z');await check(pre+tail,4,true);
    await k.insertText('补写');await check(pre+'补写'+tail,6,true);
  }
  const text='\ufeff前段\r\n\r\n$$\r\nx^2\n$$\r\n\r\n末段';
  await open(text,7);await k.press('Backspace');await check(text,7);
  await k.press('Meta+/');await k.press('Backspace');await check(text.replace('$$\r\nx',()=> '$$x'),6,true);
  await k.press('Meta+z');await check(text,7);
  const note='$$\n \n$$';await open(note,3);await k.press('Backspace');await check(note,3);
});
console.log('Mac formula boundary deletion protects delimiters while preserving empty-block dismissal, undo and source edits');
