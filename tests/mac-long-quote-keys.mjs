import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const check=async(text,at,key)=>{
    const [body,pos,live]=await p.evaluate(()=>[serialized(),active.start+active.field.selectionStart,
      active.field===document.activeElement&&!!active.node.querySelector('.mac-structured blockquote')]);
    assert.equal(body,text,key);
    assert.equal(pos,at,key);
    assert.ok(live,key+' should keep the quote editable');
  };
  const rows=Array.from({length:160},(_,i)=>'> Tide 🌘 '+i+' **wave**');
  for(const separator of ['\n>\n','\n','\n> \n']){
    const text=rows.join(separator);
    const [left,right]=await p.evaluate(text=>{
      loadFile({name:'Tides.md',text});return [blocks[0].end,blocks[1].start+2];
    },text);
    assert.equal(text.slice(left,right),separator+'> ');
    const joined=text.slice(0,left)+text.slice(right);
    for(const [key,at] of [['Backspace',right],['Delete',left]]){
      await p.evaluate(at=>draw(at),at);
      await k.press(key);await check(joined,left,key);
      await k.press('Meta+z');await check(text,at,'undo '+key);
      await k.press('Meta+Shift+z');await check(joined,left,'redo '+key);
      await k.insertText('溪');await check(joined.slice(0,left)+'溪'+joined.slice(left),left+1,'insert');
      await p.evaluate(text=>loadFile({name:'Tides.md',text}),text);
    }
    await p.evaluate(at=>draw(at),left);
    await k.press('ArrowRight');await check(text,right,'ArrowRight');
    await k.press('ArrowLeft');await check(text,left,'ArrowLeft');
    await k.press('Escape');
  }
},{width:790,height:700});
console.log('Mac quote joins and arrow keys cross display boundaries and undo to the correct visible edge');
