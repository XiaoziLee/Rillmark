import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  const source=Array.from({length:220},(_,i)=>'# '+i+'\n\n'+'内容\n\n'.repeat(4)).join('');
  const result=await f.evaluate((n,text)=>{
    let layouts=0,edits=0;
    hooks.update.push(()=>layouts++);
    hooks.changes.push(()=>edits++);
    const input=()=>n.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText'}));
    n.value=text;input();
    for(let i=0;i<3300;i++)input();
    n.setSelectionRange(3,4);input();
    return {text:state.text,layouts,edits,caret:state.caret};
  },source);
  assert.deepEqual(result,{text:source,layouts:1,edits:1,caret:3});
  await k.press('Control+z');assert.equal(await f.inputValue(),'');
  await f.fill('**再试**');assert.equal(await q('.typeset strong').textContent(),'再试');
  await k.press('Control+z');assert.equal(await f.inputValue(),'');
});
