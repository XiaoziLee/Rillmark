import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=text=>p.evaluate(text=>loadFile({name:'逐行点击.md',text}),text);
  const click=async(selector,index,expected)=>{
    const before=await p.evaluate(()=>state.text);
    const item=q(selector).nth(index),box=await item.boundingBox();
    await p.mouse.click(box.x+box.width-20,box.y+box.height/2);
    assert.equal(await f.evaluate(el=>active.start+el.selectionStart),expected);
    await k.insertText('字');
    assert.equal(await p.evaluate(()=>state.text),before.slice(0,expected)+'字'+before.slice(expected));
    await k.press('Meta+z');assert.ok(await p.evaluate(()=>!dirty));
  };
  for(const [source,tag,positions] of [
    ['1. 1\n2. 2\n3. 3','li',[4,9,14]],
    ['- 相同\n- 相同\n- 相同','li',[4,9,14]],
    ['- [x] 左\n- [ ] 右','li',[7,15]],
    ['> 相同\n>\n> 相同\n>\n> 相同','blockquote p',[4,11,18]],
    ['- $x$ 数式\n- 数式','li',[8,13]],
    ['- :smile: 亮\n- 亮','li',[11,15]],
  ]){
    for(const [i,pos] of positions.entries()){
      await open(source);await click('#paper '+tag,i,pos);
    }
  }
  for(const text of ['- 父\n  - 子\n- 末','- [x] 字\n  说明\n- [ ] 尾','> 晨\n> 午\n>\n> 夜','- 甲\n\n  乙\n\n- 丙']){
    await open(text);
    const actual=await p.evaluate(()=>{
      const b=blocks[0],walker=document.createTreeWalker(b.node,NodeFilter.SHOW_TEXT),results=[];
      while(walker.nextNode()){
        const n=walker.currentNode;
        if(!n.data.trim())continue;
        const p=n.data.indexOf(n.data.trim());
        results.push([n.data.trim(),sourceOffset(b,n,p)]);
      }
      return results;
    });
    assert.ok(actual.length>=3);
    for(const [label,at] of actual)assert.equal(at,text.indexOf(label),text);
  }
  const dense='- 甲\n- 乙\n\n'+'无关段落。\n\n'.repeat(3500);
  await open(dense);await click('#paper li',0,3);
});
console.log('Mac list and quote clicks ignore HTML layout breaks and resolve repeated text, tasks, emoji, formulas and dense rows');
