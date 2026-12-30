import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const cases=[['\n>\n',160],['\n',160],['\n> \n',24],['\n>\n',11000]];
  for(const [separator,count] of cases){
    const text=Array(count).fill('> Together **again** 🌙').join(separator);
    const left=await p.evaluate(text=>{
      loadFile({name:'Shift.md',text});return blocks[0].quotePart?blocks[0].end:text.indexOf('\n');
    },text);
    const right=left+separator.length+2;
    const check=async(a,b=a)=>{
      const [start,end,dir,live]=await p.evaluate(()=>[active.start+active.field.selectionStart,
        active.start+active.field.selectionEnd,active.field.selectionDirection,
        !!active.node.querySelector('.mac-structured blockquote')]);
      assert.deepEqual([start,end],[Math.min(a,b),Math.max(a,b)]);
      if(a!==b)assert.equal(dir,a>b?'backward':'forward');
      assert.ok(live,'show the selected break inside the quote');
    };
    for(const back of [false,true]){
      const [anchor,focus,forward,reverse]=back?[right,left,'Left','Right']:[left,right,'Right','Left'];
      await p.evaluate(i=>draw(i),anchor);
      await k.press('Shift+Arrow'+forward);await check(anchor,focus);
      await k.press('Shift+Arrow'+forward);await check(anchor,focus+(back?-2:1));
      await k.press('Shift+Arrow'+reverse);await check(anchor,focus);
      await k.press('Shift+Arrow'+reverse);await check(anchor);
      await k.press('Shift+Arrow'+forward);await check(anchor,focus);
      await k.insertText('和');
      assert.ok(await p.evaluate(expected=>serialized()===expected,text.slice(0,left)+'和'+text.slice(right)));
      await k.press('Meta+z');await check(anchor,focus);
      assert.ok(await p.evaluate(expected=>serialized()===expected,text));
      await k.press('Escape');
    }
  }
},{width:790,height:720});
console.log('Shift arrows select one complete quoted break in either direction and restore the exact selection on undo');
