import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const blocks=['### 光与影','正文','> 第一段\n>\n> 第二段','- 测量\n- [ ] 记录','结尾'];
  const text=blocks.join('\n\n');
  const check=async (index,at)=>assert.deepEqual(await f.evaluate(el=>[el.value,el.selectionStart,
    el===document.activeElement,serialized(),dirty]),[blocks[index],at,true,text,false]);
  await p.evaluate(text=>{loadFile({name:'连续写作.md',text});draw(4)},text);
  const points=[[0,4],[1,0],[2,2],[2,10],[3,2],[3,11],[4,0]];
  await check(...points[0]);
  for(const [i,pos] of points.slice(1)){await k.press('ArrowDown');await check(i,pos)}
  for(const [i,pos] of points.toReversed().slice(1)){await k.press('ArrowUp');await check(i,pos)}
  await k.press('ArrowDown');await k.press('ArrowRight');
  await k.press('ArrowUp');
  assert.ok(await f.evaluate(el=>el.selectionStart>=4&&el.selectionStart<el.value.length));
  await k.press('ArrowDown');await check(1,1);
  // One prose character falls inside the quote's gutter in this theme.
  await k.press('ArrowDown');await check(2,2);
  await k.insertText('新');assert.equal(await f.inputValue(),'> 新第一段\n>\n> 第二段');
  await k.press('Meta+z');assert.equal(await p.evaluate(()=>state.text),text);
});
console.log('Mac Up and Down move between heading, quote paragraphs, tasks and prose without entering hidden delimiters');
