import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const words=Array.from({length:10150},(_,n)=>'Wave '+n+' **echo** 🌙');
  for(const mode of ['number','repeat','task']){
    const marker=i=>mode==='task'?'- [ ] ':mode==='number'?(i+1)+'. ':'1. ';
    const format=list=>list.map((label,i)=>marker(i)+label).join('\n');
    const text=format(words);
    const at=await p.evaluate(text=>{
      loadFile({name:'Orders.md',text});
      const {ranges}=call({op:'streamRanges',text,first:true,last:true,limit:4096});
      return ranges.filter(r=>r.partial&&r.kind==='list')[11].end-1;
    },text);
    const i=text.slice(0,at).split('\n').length;
    const check=async(expected,pos)=>{
      const [exact,where,live]=await p.evaluate(expected=>[serialized()===expected,
        active.start+active.field.selectionStart,!!active.node.querySelector('.mac-structured li')],expected);
      assert.ok(exact,mode+' changed a row outside the logical edit');
      assert.equal(where,pos);
      assert.ok(live);
    };
    const change=async(key,next,pos)=>{
      await p.evaluate(at=>draw(at),at);
      await k.press(key);await check(next,pos);
      await k.press('Meta+z');await check(text,at);
      await k.press('Meta+Shift+z');await check(next,pos);
      await k.press('Meta+z');await check(text,at);
      await k.press('Escape');
    };
    const joined=words.slice();joined.splice(i-1,2,words[i-1]+words[i]);
    await change('Delete',format(joined),at);
    if(mode==='number'){
      const split=words.slice();split.splice(i,0,'');
      await change('Enter',format(split),at+marker(i).length+1);
    }
  }
},{width:860,height:740});
console.log('Delete and Return work across unmounted list runs including number shifts and repeated task markers');
