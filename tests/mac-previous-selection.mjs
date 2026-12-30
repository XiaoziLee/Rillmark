import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  for(const large of [false,true]){
    const before='### North\n\n> Before the river\n\nNext line';
    const after='### South\n\n> Across the lake\n\nOther text'+(large?'\n\nNotes'.repeat(4000):'');
    await p.evaluate(before=>{
      loadFile({name:'North.md',text:before});
      const start=paper.querySelector('h3').firstChild;
      const end=paper.querySelector('blockquote p').firstChild;
      getSelection().setBaseAndExtent(start,1,end,6);
    },before);
    assert.equal(await p.evaluate(()=>getSelection().isCollapsed),false);
    await p.evaluate(after=>loadFile({name:'South.md',text:after}),after);
    assert.deepEqual(await p.evaluate(()=>[getSelection().isCollapsed,getSelection().toString(),dirty]),[true,'',false]);
    await k.press('Backspace');
    assert.ok(await p.evaluate(after=>serialized()===after&&!dirty,after));
  }
  // An independently selected explanation outside the paper is unrelated.
  const text=await p.evaluate(()=>{
    const label=document.createElement('span');
    label.textContent='Help';document.body.append(label);
    getSelection().selectAllChildren(label);
    loadFile({name:'East.md',text:'New draft'});
    return getSelection().toString();
  });
  assert.equal(text,'Help');
});
console.log('A native Mac reader selection cannot migrate into the next document or override its first click');
