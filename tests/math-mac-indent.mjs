import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,at)=>p.evaluate(({text,at})=>{loadFile({name:'动能.md',text});draw(at)},{text,at});
  const check=async(text,at,changed=true)=>assert.deepEqual(await f.evaluate(el=>[
    serialized(),active.start+el.selectionStart,el===document.activeElement,dirty]),[text,at,true,changed]);
  for(const [l,r] of [['$$\n','\n$$'],['$$','$$'],['\\[\n','\n\\]'],['~~~ math\n','\n~~~']]){
    const pre='甲\n\n'+l,post=r+'\n\n乙',at=pre.length+1,original=pre+'x+y'+post;
    await open(original,at);
    assert.equal(await f.evaluate(el=>getComputedStyle(el).tabSize),'2');
    await k.press('Tab');await check(pre+'x +y'+post,at+1);
    await k.press('Tab');await check(pre+'x   +y'+post,at+3);
    await k.press('Meta+z');await check(pre+'x +y'+post,at+1);
    await k.press('Meta+z');await check(original,at,false);
    await k.press('Shift+Tab');await check(original,at,false);
  }
  const pre='\ufeff甲\r\n\r\n$$\r\n',post='\r\n$$\r\n\r\n乙',body='E=mc^2\n  +U(x)\r\n+T';
  const source=pre+body+post,after=pre+'  E=mc^2\n    +U(x)\r\n  +T'+post;
  await open(source,6);
  await f.evaluate(el=>{const b=equationBounds(el.value);el.setSelectionRange(b.start,b.end,'backward')});
  const sel=()=>f.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]);
  const before=await sel();await k.press('Tab');
  assert.deepEqual(await sel(),[before[0]+2,before[1]+6,'backward']);
  assert.equal(await p.evaluate(()=>serialized()),after);
  await k.press('Meta+z');assert.equal(await p.evaluate(()=>serialized()),source);
  assert.deepEqual(await sel(),before);
  await k.press('Meta+Shift+z');await k.press('Shift+Tab');
  assert.deepEqual(await sel(),before);
  assert.equal(await p.evaluate(()=>serialized()),source);
  await open('$$\nx\n$$',3);
  await k.press('Tab');await check('$$\n  x\n$$',5);
  await k.insertText('y');await check('$$\n  yx\n$$',6);
  assert.equal(await q('.equation-preview math').count(),1);
});
console.log('Mac math Tab stops, outdent, selection direction, mixed endings and two-step undo preserve both delimiters');
