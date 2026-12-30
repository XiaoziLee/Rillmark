// A single Shift+arrow from the last glyph owns the break and the next
// item's prefix. Its visible selection has no Markdown characters.
import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const check=async(a,b=a)=>{
    const [start,end,dir,shown,breaks]=await p.evaluate(()=>[active.start+active.field.selectionStart,
      active.start+active.field.selectionEnd,active.field.selectionDirection,
      !!active.node.querySelector('.mac-structured li'),
      active.node.querySelectorAll('.mac-text-selection.mac-list-break').length]);
    assert.deepEqual([start,end],[Math.min(a,b),Math.max(a,b)]);
    if(a!==b)assert.equal(dir,a>b?'backward':'forward');
    assert.ok(shown,'selection must stay in the live list');
    return breaks;
  };
  for(const [count,prefix,sep] of [
    [3,()=>'- ','\n'],[3,i=>8+i+'. ','\n'],[3,i=>i%2?'- [ ] ':'- [x] ','\n'],
    [3,()=>'+ ','\n\n'],[210,i=>36+i+'. ','\n'],[205,i=>i%2?'- [ ] ':'- [X] ','\n'],
    [130,()=>'* ','\n\n'],[11900,()=>'- [ ] ','\n'],[11900,i=>i?'1. ':'27. ','\n']
  ]){
    const lines=Array.from({length:count},(_,i)=>prefix(i)+'🌊 Water '+i+' 湖');
    const text=lines.join(sep);
    const left=await p.evaluate(text=>{
      loadFile({name:'River.md',text});
      if(state.dense){
        const {ranges}=call({op:'streamRanges',text,first:true,last:true,limit:4096});
        return ranges.filter(r=>r.partial&&r.kind==='list')[11].end-1;
      }
      return blocks[0].listPart?blocks[0].end:text.indexOf('\n');
    },text);
    const next=text.slice(0,left).split(sep).length;
    const right=left+sep.length+prefix(next).length;
    assert.equal(text.slice(right,right+2),'🌊');
    for(const back of [false,true]){
      const [anchor,focus,forward,reverse]=back?[right,left,'Left','Right']:[left,right,'Right','Left'];
      await p.evaluate(pos=>draw(pos),anchor);
      const step=()=>k.press('Shift+Arrow'+forward),retract=()=>k.press('Shift+Arrow'+reverse);
      await step();assert.equal(await check(anchor,focus),1);
      if(count===11900&&prefix(0)==='27. '){
        assert.ok(await p.evaluate(()=>Array.from(paper.querySelectorAll('ol')).every(ol=>
          ol.start===27+Number(/Water (\d+)/.exec(ol.firstElementChild.textContent)?.[1]))),
          'numbering cannot reset when two virtual ranges are merged');
      }
      await step();await check(anchor,focus+(back?-1:2));
      await retract();await check(anchor,focus);
      await retract();await check(anchor);
      await step();await check(anchor,focus);
      if(back)await k.press('Backspace');else await k.insertText('接');
      const expected=text.slice(0,left)+(back?'':'接')+text.slice(right);
      assert.ok(await p.evaluate(s=>serialized()===s,expected),'only the two items should merge');
      await check(left+(back?0:1));
      await k.press('Meta+z');await check(anchor,focus);
      assert.ok(await p.evaluate(s=>serialized()===s,text));
      await k.press('Meta+Shift+z');
      assert.ok(await p.evaluate(s=>serialized()===s,expected));
      await k.press('Meta+z');await check(anchor,focus);
      await k.press('Escape');
    }
  }
},{width:800,height:760});
console.log('Shift+Left/Right select entire ordinary, numbered and task list breaks through undo and redo');
