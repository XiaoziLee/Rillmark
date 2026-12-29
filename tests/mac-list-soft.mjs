import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,at)=>p.evaluate(({text,at})=>{loadFile({name:'清单.md',text});draw(at)},{text,at});
  const check=async(text,at=text.length,changed=true)=>assert.deepEqual(await f.evaluate(el=>[
    serialized(),active.start+el.selectionStart,el===document.activeElement,dirty]),[text,at,true,changed]);
  for(const [prefix,pad,next] of [['- ','  ','- '],['- [x] ','  ','- [ ] '],['9. ','   ','10. '],['10) ','    ','11) ']]){
    const first=prefix+'文字🌅',soft=first+'\n'+pad;
    await open(first,first.length);
    await k.press('Shift+Enter');await check(soft);
    assert.equal(await q('.mac-list-soft').count(),1);
    await k.press('Meta+z');await check(first,first.length,false);
    await k.press('Meta+Shift+z');await check(soft);
    assert.equal(await q('.mac-list-soft').count(),1);
    await k.insertText('说明');
    await check(soft+'说明');assert.equal(await q('.mac-structured li').count(),1);
    await k.press('Meta+ArrowLeft');await check(soft+'说明',soft.length);
    await k.press('Backspace');await check(first+'说明',first.length);
    await k.press('Meta+z');await check(soft+'说明',soft.length);
    await k.press('Meta+ArrowRight');await k.press('Enter');await k.insertText('第二条');
    const result=soft+'说明\n'+next+'第二条';
    await check(result);
    assert.equal(await q('.mac-structured li').count(),2);
    if(prefix.includes('['))assert.deepEqual(await q('.mac-live-task').evaluateAll(nodes=>nodes.map(n=>n.checked)),[true,false]);
    await k.press('Escape');assert.equal(await q('#paper li').count(),2);
    assert.equal(await q('#paper li br').count(),1);
    assert.equal(await p.evaluate(()=>serialized()),result);
  }
  await open('- 甲',3);await k.press('Shift+Enter');await k.press('Shift+Enter');
  await k.press('Meta+z');await k.press('Meta+Shift+z');
  await check('- 甲\n  \n  ');assert.equal(await q('.mac-list-soft').count(),2);
  const text='- [ ] 甲乙丙\n- [x] 末项';
  await open(text,8);await k.press('Shift+ArrowLeft');await k.press('Shift+Enter');
  await check('- [ ] 甲\n  丙\n- [x] 末项',10);
  await k.press('Meta+z');assert.deepEqual(await f.evaluate(el=>[serialized(),el.selectionStart,el.selectionEnd,dirty]),[text,7,8,false]);
  await open('- 父\n  - 子',9);
  await k.press('Shift+Enter');await k.insertText('下一行');await k.press('Enter');await k.insertText('同级');
  await check('- 父\n  - 子\n    下一行\n  - 同级');
  assert.equal(await q('.mac-structured ul ul li').count(),2);
});
console.log('Mac Shift-Return aligns soft list lines under their owner, even on redo and inside checked tasks and nested lists');
