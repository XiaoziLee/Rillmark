import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const letters='甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥';
  const at=()=>f.evaluate(el=>[active.start,el.selectionStart,el.selectionEnd,!!active.inlineEquation,dirty]);
  const eq='E=mc^2',prefix='甲乙 ',suffix=' 丙丁戊己庚辛壬癸';
  for(const [left,right] of [['\\(','\\)'],['$','$']]){
    for(const up of [true,false]){
      const row=prefix+left+eq+right+suffix;
      const text=[letters,row,letters].join('\n\n'),end=text.length-letters.length,mid=letters.length+2;
      const go=up?'ArrowUp':'ArrowDown',back=up?'ArrowDown':'ArrowUp';
      const hit=await p.evaluate(async({text,up,letters})=>{
        loadFile({name:'质能关系.md',text});
        // Force the initial layout to request the bundled math font.
        paper.getBoundingClientRect();await document.fonts.ready;
        const node=blocks[up?2:0].node.querySelector('p').firstChild;
        const math=blocks[1].node.querySelector('math').getBoundingClientRect();
        const r=document.createRange();
        const xs=Array.from(letters,(_,i)=>{
          r.setStart(node,i);r.collapse(true);return r.getBoundingClientRect().left;
        });
        const col=x=>xs.map((value,i)=>({i,d:Math.abs(value-x)})).sort((a,b)=>a.d-b.d)[0].i;
        const after=blocks[1].node.querySelector('p').lastChild;
        r.setStart(after,4);r.collapse(true);
        return {cols:xs.flatMap((x,i)=>x>math.left+1&&x<math.right-1?[i]:[]),
          after:col(r.getBoundingClientRect().left),xs};
      },{text,up,letters});
      assert.ok(hit.cols.length>=2);
      for(const [col,to,inside] of [[1,1,false],[hit.cols[0],prefix.length+left.length,true],
          [hit.cols.at(-1),prefix.length+left.length,true],[hit.after,row.length-suffix.length+4,false]]){
        const start=(up?end:0)+col;
        await p.evaluate(start=>draw(start),start);await k.press(go);
        assert.deepEqual(await at(),[mid,to,to,inside,false]);
        if(inside){
          assert.equal(await q('.inline-preview msup').count(),1);
          const x=await p.evaluate(()=>projectedCaretBox(active.field).left);
          const out=hit.xs.map((v,i)=>({i,d:Math.abs(v-x)})).sort((a,b)=>a.d-b.d)[0].i;
          await k.press(back);assert.deepEqual(await at(),[up?end:0,out,out,false,false]);
          await p.evaluate(start=>draw(start),start);await k.press(go);
        }
        await k.insertText('Z');
        assert.equal(await p.evaluate(()=>serialized()),text.slice(0,mid+to)+'Z'+text.slice(mid+to));
        await k.press('Meta+z');assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
      }
    }
  }
  const quote='> '+letters.slice(0,9)+'\n>\n> 甲乙 \\(E=mc^2\\) 丙丁';
  await p.evaluate(text=>{loadFile({name:'引文.md',text});draw(6)},quote);
  await k.press('ArrowDown');
  const pos=quote.indexOf(eq);assert.deepEqual(await at(),[0,pos,pos,true,false]);
  await k.press('Alt+ArrowDown');await k.press('ArrowDown');
  assert.deepEqual(await at(),[0,pos,pos,true,false]);
  await k.press('Escape');await k.press('ArrowUp');
  assert.ok(await f.evaluate(el=>el.selectionStart>2&&el.selectionStart<9&&!active.inlineEquation));
  assert.equal(await p.evaluate(()=>serialized()),quote);
});
console.log('Mac vertical entry targets the TeX body at a painted inline formula, preserving adjacent words and template keys');
