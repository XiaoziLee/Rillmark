import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,at)=>p.evaluate(({text,at})=>{loadFile({name:'合并.md',text});draw(at)},{text,at});
  const check=async(text,at,changed=true)=>assert.deepEqual(await f.evaluate(el=>[
    serialized(),el.selectionStart,el.selectionEnd,dirty]),[text,at,at,changed]);
  for(const [first,rest,result] of [
    ['- 父','  - 子一\n  - 子二\n- 同级','子一\n  - 子二\n- 同级'],
    ['- 父\n  - 子二','- 同级','同级'],
    ['1. 父项','   1. 早\n   2. 晚\n2. 末项\n3. 终章','早\n   2. 晚\n2. 末项\n3. 终章'],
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
  await open('- 甲\n- 乙',3);
  await f.evaluate(el=>el.dispatchEvent(new InputEvent('beforeinput',{inputType:'deleteContentForward',bubbles:true,cancelable:true})));
  await check('- 甲乙',3);
  await open('- 甲\n  - 子',3);await k.press('Delete');await check('- 甲子',3);
  await open('- 甲\n- 乙',3);await k.press('Meta+/');await k.press('Delete');await check('- 甲- 乙',3);
});
console.log('Mac list Delete joins one visible line at a time and preserves sibling numbering, task state, caret and undo');
