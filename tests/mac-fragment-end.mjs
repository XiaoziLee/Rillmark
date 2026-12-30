import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {coldEdge} from './helpers/mac-cold-edge.mjs';

await test(async(p,k,f,q)=>{
  const cold=await coldEdge(p,q);
  const source='| Heading | Velocity |\n| --- | --- |\n'+'| Same | 月🌙\\|光 |\n'.repeat(620);
  const cell=q('.table-fragment input:focus');
  let id=0;
  for(const large of [false,true])for(const eol of ['\n','\r\n'])for(const blank of [false,true]){
    const body=(source+(blank?'\n':'')).replaceAll('\n',eol);
    const text=large?body:'\ufeff'+'正文。\r\n\r\n'.repeat(4100)+body;
    if(large){
      await cold(text,++id);
      await k.press('Meta+ArrowDown');
      await p.waitForFunction(()=>indexReply&&!flow.reading);
      await p.evaluate(()=>indexReply());
      await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending')||active?.contextChecked);
    }else{
      await p.evaluate(text=>loadFile({name:'Velocity.md',text}),text);
      await k.press('Meta+End');
    }
    const exact=async(expected=text)=>assert.ok(await p.evaluate(({large,expected,clean})=>
      (large?(pageEdits.get(39)?.text??tail):serialized())===expected&&dirty!==clean,
      {large,expected,clean:expected===text}));
    await exact();
    if(blank){
      assert.equal(await f.inputValue(),'');
      await k.insertText('末');await exact(text+'末');
    }else{
      assert.deepEqual(await cell.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd]),['月🌙|光',5,5]);
      await k.insertText('末');await exact(text.slice(0,-2-eol.length)+'末 |'+eol);
    }
    await k.press('Meta+z');await p.waitForFunction(()=>!flow.reading&&!dirty);
    await exact();
    if(!blank)assert.equal(await cell.inputValue(),'月🌙|光');
  }
},{width:770,height:510});
console.log('Mac End distinguishes terminal LF and CRLF from a real paragraph after a split table');
