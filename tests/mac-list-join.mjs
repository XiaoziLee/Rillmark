import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,at)=>p.evaluate(({text,at})=>{loadFile({name:'清单.md',text});draw(at)},{text,at});
  const check=async(text,at)=>assert.deepEqual(await p.evaluate(()=>[serialized(),state.caret,active.field===document.activeElement]),[text,at,true]);
  for(const [first,next,pad] of [['- 甲🌜','- ','  '],['9. 甲🌜','10. ','   '],['- [x] 甲🌜','- [ ] ','  ']]){
    const text=first+'\n'+next+'乙\n'+next+'丙';
    const step=first+'\n\n'+pad+'乙\n\n'+next+'丙';
    const joined=first+'乙\n\n'+next+'丙';
    await open(text,text.indexOf('乙'));
    await k.press('Backspace');await check(step,step.indexOf('乙'));
    assert.equal(await q('.mac-structured li').count(),2);
    assert.equal(await q('.mac-list-follow').textContent(),'乙');
    await k.press('Backspace');await check(joined,first.length);
    await k.press('Meta+z');await check(step,step.indexOf('乙'));
    await k.press('Meta+z');await check(text,text.indexOf('乙'));
    await k.press('Meta+Shift+z');await check(step,step.indexOf('乙'));
    await k.insertText('新');await check(step.replace('乙','新乙'),step.indexOf('乙')+1);
    await k.press('Escape');assert.equal(await q('#paper li').count(),2);
    assert.ok((await q('#paper li').first().textContent()).includes('新乙'));
  }
  await open('- 甲\n- 乙',2);await k.press('Backspace');await check('甲\n\n- 乙',0);
  await open('- 甲\n  - 乙',8);await k.press('Backspace');await check('- 甲\n- 乙',6);
});
console.log('Mac list Backspace makes an indented paragraph then joins text, preserving following items and undo');
