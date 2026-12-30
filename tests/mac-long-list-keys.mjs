import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const check=async(text,at)=>{
    const [body,pos,live]=await p.evaluate(()=>[serialized(),active.start+active.field.selectionStart,
      active.field===document.activeElement&&!!active.node.querySelector('.mac-structured li')]);
    assert.equal(body,text);
    assert.equal(pos,at);
    assert.ok(live,'the target stays in the list editor');
  };
  const change=async(text,at,key,next,pos)=>{
    await p.evaluate(({text,at})=>{loadFile({name:'Orders.md',text});draw(at)},{text,at});
    await k.press(key);await check(next,pos);
    await k.press('Meta+z');await check(text,at);
    await k.press('Meta+Shift+z');await check(next,pos);
    await k.insertText('墨');await check(next.slice(0,pos)+'墨'+next.slice(pos),pos+1);
    await k.press('Escape');
  };
  const words=Array.from({length:226},(_,i)=>'Wave 🌘 '+i);
  const numbered=rows=>rows.map((word,i)=>(36+i)+'. '+word).join('\n');
  const text=numbered(words);
  const cut=await p.evaluate(text=>{
    loadFile({name:'Orders.md',text});return blocks[0].node.querySelectorAll('li').length;
  },text);
  assert.equal(cut,64); // The first section ends on 99, the next starts on 100.
  for(const i of [cut-7,cut,2*cut]){
    const at=text.indexOf('\n'+(36+i)+'. ');
    let rows=words.slice();rows.splice(i,0,'');
    await change(text,at,'Enter',numbered(rows),at+String(36+i).length+3);
    rows=words.slice();rows.splice(i-1,2,words[i-1]+words[i]);
    await change(text,at,'Delete',numbered(rows),at);
  }
  for(const prefix of ['- ','- [x] ']){
    const lines=words.map(w=>prefix+w),text=lines.join('\n'),edge=text.indexOf('\n'+lines[cut]);
    const first=edge+1+prefix.length;
    const step=text.slice(0,edge)+'\n\n  '+words[cut]+'\n'+text.slice(first+words[cut].length);
    await change(text,first,'Backspace',step,edge+4);
    await change(step,edge+4,'Backspace',text.slice(0,edge)+step.slice(edge+4),edge);
    await change(text,edge,'Delete',text.slice(0,edge)+text.slice(first),edge);
    const child=text.slice(0,edge+1)+'  '+text.slice(edge+1);
    await change(text,first,'Tab',child,first+2);
    await change(child,first+2,'Shift+Tab',text,first);
  }
},{width:800,height:740});
console.log('Long list keys join, split, indent and renumber across sections with reversible source and caret positions');
