import {test} from './browser.mjs';
import assert from 'node:assert/strict';

// The first visible node before an offscreen caret belongs to a distant
// run. A modifier must never turn that gap into the deletion range.
await test(async(p,k,f)=>{
  await p.evaluate(async()=>{
    window.manuscript=Array.from({length:3300},(_,i)=>'正文'+i+'\r\n\r\n').join('');
    loadFile({name:'普通稿.md',text:manuscript});
    await flow.jump({page:0,offset:state.text.indexOf('正文1632\n')});
    const node=active.node.parentElement.firstElementChild;
    window.point=blocks.find(b=>b.node===node).start;
    draw(point);
    scrollPane.scrollTop=0;
  });
  await p.waitForFunction(()=>state.dense&&active?.start===point&&active.field.selectionStart===0&&
    blocks[blocks.indexOf(active.block)-1]?.end<point-1000);
  const dispatch=key=>f.evaluate((el,key)=>el.dispatchEvent(new KeyboardEvent('keydown',{
    key,altKey:true,bubbles:true,cancelable:true
  })),key);
  for(const key of ['Backspace','ArrowLeft','ArrowUp']){
    assert.ok(await dispatch(key),key+' must stay with the text field');
    assert.ok(await p.evaluate(()=>!dirty&&serialized()===manuscript&&active?.start===point),key);
  }
  await k.press('Alt+Backspace');
  assert.ok(await p.evaluate(()=>!dirty&&serialized()===manuscript));
});
console.log('Option navigation and word deletion cannot consume the gap to a distant mounted paragraph');
