import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=text=>p.evaluate(text=>loadFile({name:'路线.md',text}),text);
  const layout=()=>p.evaluate(async()=>{
    await document.fonts.ready;
    return Array.from(paper.querySelectorAll('ul,ol,li,input[type=checkbox]'),el=>{
      const b=el.getBoundingClientRect();
      return [el.localName,el.start??el.checked??null,Math.round(b.x),Math.round(b.y)];
    });
  });
  const check=async(text,pos,dirty=true)=>assert.deepEqual(await f.evaluate(el=>[
    serialized(),active.start+el.selectionStart,active.start+el.selectionEnd,
    document.activeElement===el,dirty]),[text,pos,pos,true,dirty]);
  for(const [text,types] of [
    ['- 山脚\n  1. 水面🌱\n  2. 瀑布\n- 山顶','ul li ol li li li'],
    ['10. 山脚\n    - [x] 水面🌱\n    - [ ] 瀑布\n11. 山顶','ol li ul li input li input li'],
    ['1. 山脚\n   - [ ] 栈道\n     1. 水面🌱\n2. 山顶','ol li ul li input ol li li'],
    ['- 山脚\n  1. 水面🌱\n  * 瀑布\n- 山顶','ul li ol li ul li li'],
    ['1. 山脚\n   - 观景台\n   1. 水面🌱\n2. 山顶','ol li ul li ol li li'],
    ['- 山脚\n  1. 水面🌱\n- 山顶\n  - 瀑布','ul li ol li li ul li'],
    ['- 山脚\n\n  9. 水面🌱\n  10. 瀑布','ul li ol li li'],
    ['- 山脚\n  1. 水面🌱\n\n  说明\n\n  9. 瀑布','ul li ol li ol li'],
  ]){
    await open(text);
    const before=await layout();
    assert.equal(before.map(r=>r[0]).join(' '),types);
    const at=text.indexOf('🌱')+2;
    await p.evaluate(at=>draw(at),at);
    await check(text,at,false);
    assert.equal(await q('.mac-structured').count(),1,text);
    assert.deepEqual(await layout(),before,text);
    await k.insertText('岸');
    await check(text.replace('🌱','🌱岸'),at+1);
    assert.deepEqual(await layout(),before);
    await k.press('Meta+z');await check(text,at,false);
    await k.press('Escape');assert.deepEqual(await layout(),before);
  }
  // Click the second occurrence, then split it. Only its own sequence advances.
  const base='- 路线\n  1. 水\n  2. 水\n  3. 树\n- 终点';
  await open(base);await q('ol li').nth(1).click();await k.press('Meta+ArrowRight');
  const pos=base.lastIndexOf('水')+1;
  await check(base,pos,false);
  await k.press('Enter');
  const split=base.replace('  3. 树','  3. \n  4. 树');
  await check(split,pos+6);assert.equal(await q('.mac-structured ol li').count(),4);
  await k.press('Meta+z');await check(base,pos,false);
  await k.press('Meta+Shift+z');await check(split,pos+6);
  await k.insertText('泉');await check(split.replace('3. ','3. 泉'),pos+7);
  await k.press('Escape');assert.deepEqual(await q('ol li').allTextContents(),['水','水','泉','树']);

  const tasks='10. 清单\n    - [x] 瀑布\n    - [ ] 水面🌱\n11. 回家';
  await open(tasks);
  await q('ul li').nth(1).click();await k.press('Meta+ArrowRight');
  const end=tasks.indexOf('🌱')+2;
  await check(tasks,end,false);await k.press('Control+x');
  await check(tasks.replace('[ ]','[x]'),end);
  await k.press('Enter');await k.insertText('返程');
  const updated=tasks.replace('[ ]','[x]').replace('🌱','🌱\n    - [ ] 返程');
  await check(updated,updated.indexOf('返程')+2);
  assert.deepEqual(await q('.mac-live-task').evaluateAll(boxes=>boxes.map(b=>b.checked)),[true,true,false]);
  await k.press('Meta+/');assert.equal(await f.inputValue(),updated);
});
console.log('Mixed list markers, checkboxes, numbered splits, positions and source agree during Mac editing');
