import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,at)=>p.evaluate(({text,at})=>{loadFile({name:'合并.md',text});draw(at)},{text,at});
  const check=async(text,at,changed=true)=>assert.deepEqual(await f.evaluate(el=>[
    serialized(),el.selectionStart,el.selectionEnd,dirty]),[text,at,at,changed]);
  for(const [first,rest,result] of [
    ['- 甲🌱\n  - 子','\n  旁注\n- 末项','旁注\n- 末项'],
    ['- * 子','\n  旁注','旁注'],
    ['9. 甲\n   1. 子\n\n   旁注','10. 乙\n11. 丙','乙\n10. 丙'],
    ['- 父','  - 子一\n  - 子二\n- 同级','子一\n  - 子二\n- 同级'],
    ['- 父\n  - 子二','- 同级','同级'],
    ['1. 父项','   1. 早\n   2. 晚\n2. 末项\n3. 终章','早\n\n   2. 晚\n2. 末项\n3. 终章'],
    ['1. 父项早\n   2. 晚','2. 末项\n3. 终章','末项\n3. 终章'],
    ['9. 第一项','10. 第二项\n11. 插入\n12. 第三项','第二项\n10. 插入\n11. 第三项'],
    ['- [ ] 晨🌃','- [x] 晚\n- [x] 夜','晚\n- [x] 夜'],
    ['- 甲','  说明\n- 乙','说明\n- 乙'],
    ['- 甲','\n  说明\n\n- 乙','说明\n\n- 乙'],
    ['1. 甲\n   说明','2. 乙\n3. 丙','乙\n2. 丙'],
    ['- 甲\n  - 子','  - 乙\n- 丙','乙\n- 丙'],
    ['9. 甲','10. 乙\n    说明\n11. 丙','乙\n   说明\n10. 丙'],
  ]){
    const source=first+'\n'+rest,at=first.length;
    await open(source,at);await k.press('Delete');await check(first+result,at);
    await k.insertText('接');await check(first+'接'+result,at+1);
    await k.press('Meta+z');await check(first+result,at);
    await k.press('Meta+z');await check(source,at,false);
    await k.press('Meta+Shift+z');await check(first+result,at);
    if(first.includes('[ ]'))assert.deepEqual(await q('.mac-live-task').evaluateAll(all=>all.map(el=>el.checked)),[false,true]);
  }
  // A remaining child numbered 2 must survive a fresh parse as a child,
  // including within a quote that needs its own blank separator.
  for(const prefix of ['','> ','> > ']){
    const parent=prefix+'- 站点';
    const source=parent+'\n'+prefix+'  1. 甲\n'+prefix+'  2. 乙';
    const expected=parent+'甲\n'+prefix.trimEnd()+'\n'+prefix+'  2. 乙';
    await open(source,parent.length);await k.press('Delete');
    await check(expected,parent.length);
    assert.equal(await q('.mac-structured ul ol[start="2"] li').textContent(),'乙');
    await k.press('Meta+z');await check(source,parent.length,false);
    await k.press('Meta+Shift+z');await check(expected,parent.length);
    await p.evaluate(text=>loadFile({name:'重开.md',text}),expected);
    assert.equal(await q('ul ol[start="2"] li').textContent(),'乙');
  }
  await open('- 甲\n- 乙',3);
  await f.evaluate(el=>el.dispatchEvent(new InputEvent('beforeinput',{inputType:'deleteContentForward',bubbles:true,cancelable:true})));
  await check('- 甲乙',3);
  await open('- 甲\n  - 子',3);await k.press('Delete');await check('- 甲子',3);
  await open('- 甲\n- 乙',3);await k.press('Meta+/');await k.press('Delete');await check('- 甲- 乙',3);
});
console.log('Mac list Delete joins one visible line at a time and preserves sibling numbering, task state, caret and undo');
