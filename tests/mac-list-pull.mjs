import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,at)=>p.evaluate(({text,at})=>{loadFile({name:'段落与列表.md',text});draw(at)},{text,at});
  const check=async(text,at,changed=true)=>assert.deepEqual(await f.evaluate(el=>[
    serialized(),active.start+el.selectionStart,el===document.activeElement,dirty]),[text,at,true,changed]);
  for(const [first,list,result] of [
    ['### 标题','- 第一项\n- 第二项','第一项\n\n- 第二项'],
    ['正文','1. 早上\n2. 中午\n3. 晚上','早上\n\n2. 中午\n3. 晚上'],
    ['任务','- [x] 完成\n- [ ] 下一项','完成\n\n- [ ] 下一项'],
    ['开头🌅','- **唯一**','**唯一**'],
    ['前','9. 甲\n10. 乙\n11. 丙','甲\n\n10. 乙\n11. 丙'],
  ]){
    const tail='\n\n结尾',text=first+'\n\n'+list+tail,at=first.length;
    await open(text,at);await k.press('Delete');await check(first+result+tail,at);
    await k.press('Meta+z');await check(text,at,false);
    await k.press('Meta+Shift+z');await check(first+result+tail,at);
    await k.insertText('接');await check(first+'接'+result+tail,at+1);
  }
  await open('\n\n- [x] 完成\n- [ ] 保留',0);await k.press('Delete');await check('- [x] 完成\n- [ ] 保留',6);
  await k.insertText('仍');await check('- [x] 仍完成\n- [ ] 保留',7);
  const nested='开头\n\n- 父\n  - 子';
  await open(nested,2);await k.press('Delete');await check(nested,2,false);
  const mixed='\ufeff开头\r\n\r\n- 父\n- 子\r\n\r\n尾';
  await open(mixed,2);await k.press('Delete');await k.press('Meta+z');await check(mixed,2,false);
});
console.log('A Mac heading or paragraph absorbs one list item and leaves the following checkboxes, numbering and source intact');
