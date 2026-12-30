import {test} from './browser.mjs';
import {diskMotion} from './helpers/mac-disk-motion.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const drag=await diskMotion(p,k,q);
  for(const back of [false,true]){
    const {last,text,selection,focus,replace}=await (back?
      drag(['banks',1],['morning',2]):drag(['Upstream',4],['moonlight',2]));
    const row=back?'Before moonlight':'轻舟 🌊 clear morning';
    // Independently measure the nearest visible grapheme in the reader,
    // including the quote inset, prior to mounting the editing field.
    const index=await p.evaluate(({row,x})=>{
      const it=document.createTreeWalker(paper,NodeFilter.SHOW_TEXT),r=document.createRange();
      while(it.nextNode()){
        const node=it.currentNode,start=node.data.indexOf(row);
        if(start<0)continue;
        let best,min=Infinity;
        const stops=[...new Intl.Segmenter('zh',{granularity:'grapheme'}).segment(row)].map(s=>s.index);
        for(const i of [...stops,row.length]){
          r.setStart(node,start+i);r.collapse(true);
          const d=Math.abs(r.getBoundingClientRect().left-x);
          if(d<min){min=d;best=i}
        }
        return best;
      }
    },{row,x:last[0]});
    assert.ok(Number.isInteger(index));
    const next=text.indexOf(row)+index;
    const step=()=>k.press(back?'Shift+ArrowUp':'Shift+ArrowDown');
    await step();await selection(next);
    await k.press(back?'Shift+ArrowDown':'Shift+ArrowUp');
    await selection(focus);await step();await replace(next,back?'':'溪🌙');
  }
  const edge=await drag(['morning',3],['Upstream',4]);
  await k.press('Shift+ArrowUp');await edge.unchanged();
},{width:830,height:760});
console.log('Vertical Shift after a Mac disk drag retains the anchor, follows the rendered column and undoes the exact change');
