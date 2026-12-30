import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const line='abcdefghijklmnop';
  const at=async(anchor,focus)=>{
    const [a,b,dir,live]=await p.evaluate(()=>[active.start+active.field.selectionStart,
      active.start+active.field.selectionEnd,active.field.selectionDirection,
      !!active.node.querySelector('.mac-structured li')]);
    assert.deepEqual([a,b],[Math.min(anchor,focus),Math.max(anchor,focus)]);
    if(anchor!==focus)assert.equal(dir,focus<anchor?'backward':'forward');
    assert.ok(live);
  };
  for(const [count,marker,sep] of [
    [6,i=>(8+i)+'. ','\n'],[6,()=>'- [x] ','\n'],[230,i=>(36+i)+'. ','\n'],
    [240,i=>i%2?'- [ ] ':'- [x] ','\n'],[201,()=>'- ','\n\n'],
    [14000,i=>i?'1. ':'39. ','\n']
  ]){
    const rows=Array.from({length:count},(_,i)=>marker(i)+line);
    const text=rows.join(sep);
    const cut=await p.evaluate(text=>{
      loadFile({name:'On the river.md',text});
      if(!state.dense)return blocks[0].listPart?64:2;
      const {ranges}=call({op:'streamRanges',text,first:true,last:true,limit:4096});
      const end=ranges.filter(r=>r.kind==='list')[10].end-1;
      return text.slice(0,end).split('\n').length;
    },text);
    let start=0;
    const positions=rows.map((s,i)=>{
      const p=start+marker(i).length+4;
      start+=s.length+sep.length;
      return p;
    });
    for(const back of [false,true]){
      const dir=back?-1:1,base=back?cut:cut-1;
      const pos=n=>positions[base+dir*n];
      await p.evaluate(i=>draw(i),pos(0));
      const more=()=>k.press(back?'Shift+ArrowUp':'Shift+ArrowDown');
      const less=()=>k.press(back?'Shift+ArrowDown':'Shift+ArrowUp');
      for(const n of [1,2]){await more();await at(pos(0),pos(n))}
      for(const n of [1,0]){await less();await at(pos(0),pos(n))}
      await more();await at(pos(0),pos(1));
      await k.press('Backspace');
      const expected=text.slice(0,positions[cut-1])+text.slice(positions[cut]);
      assert.ok(await p.evaluate(s=>serialized()===s,expected),'keep the original markers outside the selection');
      await k.press('Meta+z');await at(pos(0),pos(1));
      assert.ok(await p.evaluate(s=>serialized()===s,text));
      await k.press('Escape');
    }
  }
  // Reaching a shorter row must not erase the column on the way back.
  const text='- '+line+'\n- x\n- '+line;
  await p.evaluate(text=>{loadFile({name:'Short.md',text});draw(11)},text);
  await k.press('Shift+ArrowDown');await at(11,text.indexOf('\n- x')+4);
  await k.press('Shift+ArrowDown');await at(11,text.lastIndexOf(line)+9);
  await k.press('Shift+ArrowUp');await k.press('Shift+ArrowUp');await at(11,11);
},{width:830,height:680});
console.log('Mac vertical list ranges stay at a painted column through marker changes, short rows, run edges and undo');
