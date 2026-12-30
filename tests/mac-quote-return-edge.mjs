import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const rows=Array.from({length:180},(_,i)=>'> Tide '+i+' **wave** 🌙');
  for(const separator of ['\n>\n','\n'])for(const key of ['Enter','Shift+Enter']){
    const text=rows.join(separator);
    const open=async edge=>p.evaluate(({edge,text})=>{
      loadFile({name:'Tide.md',text});
      const at=edge?blocks[0].end:text.indexOf('\n');
      draw(at);return at;
    },{edge,text});
    const check=async(expected,pos)=>{
      const [body,at,live]=await p.evaluate(()=>[serialized(),active.start+active.field.selectionStart,
        !!active.node.querySelector('.mac-quote-line .inline-caret')]);
      assert.equal(body,expected);
      assert.equal(at,pos);
      assert.ok(live,key+' needs a writable line inside the quote');
    };
    for(const edge of [true,false]){
      const at=await open(edge),insert=key==='Enter'?'\n>\n> ':'\n> ';
      const head=text.slice(0,at)+insert,tail=text.slice(at);
      await k.press(key);await check(head+tail,head.length);
      await k.insertText('月');await check(head+'月'+tail,head.length+1);
      await k.press('Meta+z');await check(head+tail,head.length);
      await k.press('Meta+z');await check(text,at);
      await k.press('Meta+Shift+z');await check(head+tail,head.length);
      await k.press('Escape');
    }
  }
},{width:770,height:740});
console.log('Return and Shift-Return between quoted lines expose a live caret and restore the exact gap on redo');
