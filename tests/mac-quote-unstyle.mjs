import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const check=async(raw,pos,dirtyFlag)=>{
    assert.ok(await p.evaluate(({raw,pos,dirtyFlag})=>serialized()===raw&&dirty===dirtyFlag&&
      active.field===document.activeElement&&active.start+active.field.selectionStart===pos&&
      active.field.selectionStart===active.field.selectionEnd,{raw,pos,dirtyFlag}),JSON.stringify({pos,dirtyFlag}));
  };
  for(const n of [2,48,49,168,220]){
    const rows=Array.from({length:n},(_,i)=>i?'潮声 '+i+' 🌊':'North **bank**');
    const prefix='\ufeffOpening\r\n\r\n',end=n===220?'':'\r\n>\r\n> South bank\r\n> moon\r\n\r\nEnd';
    const source=prefix+rows.map(r=>'> '+r).join('\r\n')+end;
    for(const back of [true,false]){
      // Backspace removes the quote. Forward Delete also joins to Opening.
      const at=back?11:7,after=back?9:7;
      const want=(back?prefix:'\ufeffOpening')+rows.join('\r\n')+end.replace('\r\n>\r\n','\r\n\r\n');
      await p.evaluate(({source,at})=>{loadFile({name:'Shore.md',text:source});draw(at)},{source,at});
      await check(source,at,false);
      await k.press(back?'Backspace':'Delete');await check(want,after,true);
      await k.press('Meta+z');await check(source,at,false);
      await k.press('Meta+Shift+z');await check(want,after,true);
      await k.insertText('🌿');await check(want.replace('North','🌿North'),after+2,true);
      await k.press('Escape');
      assert.equal(await q('#paper blockquote').count(),end?1:0);
      if(end)assert.equal((await q('#paper blockquote').textContent()).trim().split(/\s+/).join(' '),'South bank moon');
    }
  }
},{width:850,height:740});
console.log('Mac Backspace removes one quoted paragraph including its soft lines, even across rendering boundaries');
