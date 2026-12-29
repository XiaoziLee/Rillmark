import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,at)=>p.evaluate(({text,at})=>{loadFile({name:'拆行.md',text});draw(at)},{text,at});
  const check=async(text,at,changed=true)=>assert.deepEqual(await f.evaluate(el=>[
    serialized(),active.start+el.selectionStart,el===document.activeElement,dirty]),[text,at,true,changed]);
  for(const [l,r] of [['$$\n','\n$$'],['\\[\n','\n\\]'],['~~~ math\n','\n~~~']]){
    const pre='上一段\n\n'+l,post=r+'\n\n下一段',at=pre.length+3,text=pre+'  a+b'+post;
    await open(text,at);await k.press('Enter');await check(pre+'  a\n  +b'+post,at+3);
    await k.insertText('Q');await k.press('Shift+Enter');await k.insertText('W');
    await check(pre+'  a\n  Q\nW+b'+post,at+6);
    assert.equal(await q('.equation-preview math').count(),1);
    await open(text,at);await k.press('Enter');await k.press('Meta+z');await check(text,at,false);
    await k.press('Meta+Shift+z');await check(pre+'  a\n  +b'+post,at+3);
  }
  const pre='\ufeff甲\r\n\r\n$$\r\n',post='\r\n$$\n\n乙',text=pre+'  x🌙+y'+post;
  await open(text,9);
  await f.evaluate(el=>el.setSelectionRange(6,9,'backward'));
  await k.press('Enter');await check(pre+'  x\r\n  y'+post,12);
  await k.press('Meta+z');await check(text,9,false);
  assert.deepEqual(await f.evaluate(el=>[el.selectionEnd,el.selectionDirection]),[9,'backward']);
  const start='$$\n  a\n$$';
  await open(start,6);await k.press('Enter');await k.press('Enter');await k.insertText('Q');
  await check('$$\n  a\n  \n  Q\n$$',13);
  await open(start,6);await k.press('Meta+/');await k.press('Enter');
  assert.equal(await p.evaluate(()=>serialized()),'$$\n  a\n\n$$');
});
console.log('Mac formula Return carries leading whitespace, Shift-Return breaks plainly, undo restores selected TeX');
