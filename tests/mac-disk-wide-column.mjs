import {test} from './browser.mjs';
import {macWideRange} from './helpers/mac-wide-range.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const same='South bank below the bridge',formula='\\(x_i^2+y_i^2\\)';
  const ruler='o'.repeat(27),soft='溪'.repeat(160);
  const {start,check,change,n,head}=await macWideRange(p,k,q,
    ['x',same+' again',ruler,'At '+formula+' noon',soft]);
  for(const back of [false,true]){
    const a={page:back?n:0,offset:7},at=offset=>({page:back?0:n,offset});
    const step=async(up,expected)=>{
      await k.press(up?'Shift+ArrowUp':'Shift+ArrowDown');
      await check(a,at(expected));
    };
    const first=head.indexOf(same)+17,second=head.lastIndexOf(same)+17,short=head.indexOf('\nx\n')+2;
    await start(a,at(first));
    await step(false,short);await step(false,second);
    await step(true,short);await step(true,first);
    await change(a,at(first),back?'归舟':'');

    // Locate a real painted column in each half of the equation. Either
    // stop must include both delimiters or neither, in both directions.
    const base=head.indexOf(ruler),tex=head.indexOf(formula);
    await start(a,at(base));
    const columns=await p.evaluate(ruler=>{
      const it=document.createTreeWalker(paper,NodeFilter.SHOW_TEXT),r=document.createRange();
      const m=paper.querySelector('math')?.getBoundingClientRect();
      while(m&&it.nextNode()){
        if(it.currentNode.data!==ruler)continue;
        const stops=[[],[]];
        for(let i=1;i<ruler.length;i++){
          r.setStart(it.currentNode,i);r.collapse(true);
          const x=r.getBoundingClientRect().left;
          if(m.left<x&&x<m.right)stops[Number(x-m.left>=m.width/2)].push(i);
        }
        return stops.map(s=>s.at(Math.floor(s.length/2)));
      }
    },ruler);
    assert.ok(columns?.every(Number.isInteger));
    for(const [i,column] of columns.entries()){
      await start(a,at(base+column));
      await step(false,i?tex+formula.length:tex);
      await step(true,base+column);
    }

    const pos=head.indexOf(soft)+7;
    await start(a,at(pos));
    const stride=await p.evaluate(text=>{
      const it=document.createTreeWalker(paper,NodeFilter.SHOW_TEXT),r=document.createRange();
      while(it.nextNode()){
        const node=it.currentNode;
        if(node.data!==text)continue;
        const y=i=>{r.setStart(node,i);r.setEnd(node,i+1);return r.getBoundingClientRect().top};
        for(let i=1;i<node.length;i++)if(y(i)>y(0))return i;
      }
    },soft);
    assert.ok(stride>7&&stride<75);
    await step(false,pos+stride);await step(false,pos+2*stride);
    await step(true,pos+stride);await step(true,pos);
  }
},{width:830,height:760});
