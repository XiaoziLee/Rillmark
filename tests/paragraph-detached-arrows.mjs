import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f)=>{
  for(const up of [false,true]){
    await p.evaluate(async up=>{
      window.sample=Array.from({length:3600},(_,i)=>'正文'+i+'\r\n\r\n').join('');
      loadFile({name:'长稿.md',text:sample});
      await flow.jump({page:0,offset:state.text.indexOf('正文1632\n')});
      const run=active.node.parentElement;
      const node=up?run.firstElementChild:run.lastElementChild;
      const block=blocks.find(b=>b.node===node);
      window.at=up?block.start:block.end;
      window.row=Number(state.text.slice(block.start+2,block.end));
      draw(block.start+2);
      scrollPane.scrollTop=up?0:scrollPane.scrollHeight;
    },up);
    await p.waitForFunction(up=>{
      const i=blocks.indexOf(active.block);
      return up?blocks[i-1]?.end<active.start-1000:blocks[i+1]?.start>active.end+1000;
    },up);
    await k.press(up?'ArrowUp':'ArrowDown');
    assert.ok(await p.evaluate(up=>!dirty&&serialized()===sample&&active.field.value==='正文'+(row+(up?-1:1))&&
      active.field.selectionStart===2&&active.field===document.activeElement,up));
  }
});
