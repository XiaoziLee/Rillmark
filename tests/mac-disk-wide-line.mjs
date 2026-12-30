import {test} from './browser.mjs';
import {macWideRange} from './helpers/mac-wide-range.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const styled='> **Bright** :smile: clear \\(x_i+1\\) [river](shore.md)';
  const wrapped='沿着小溪走过湖边的长路'.repeat(17);
  const {start,check,change,n,head}=await macWideRange(p,k,q,[styled,wrapped]);
  const step=async left=>{
    // A background math index may also fetch pages. Check the actual
    // selection records, independently of unrelated background traffic.
    await p.evaluate(()=>{window.beforeRows=streamSelection.current.data.records});
    await k.press(left?'Meta+Shift+ArrowLeft':'Meta+Shift+ArrowRight');
    assert.ok(await p.evaluate(()=>streamSelection.current?.data?.records===beforeRows));
  };
  for(const [word,first,last,back] of [
    ['sky','Blue','lake',false],['Heading','Heading','Heading',true],
    ['waters','Bright waters','river',true],['clear','**Bright','(shore.md)',false]
  ]){
    const a={page:back?n:0,offset:7},at=offset=>({page:back?0:n,offset});
    const begin=at(head.indexOf(first)),end=at(head.indexOf(last,begin.offset)+last.length);
    await start(a,at(head.indexOf(word)+1));
    for(const left of [true,false,true]){
      await step(left);await check(a,left?begin:end);
    }
    await change(a,begin,back?'岸🌊':'');
  }
  // Infer the middle visual line independently, from individual CJK glyph
  // boxes. Both directions should stop at a soft wrap, not the paragraph.
  const a={page:0,offset:7},at=i=>({page:n,offset:head.indexOf(wrapped)+i});
  await start(a,at(73));
  const limits=await p.evaluate(text=>{
    const it=document.createTreeWalker(paper,NodeFilter.SHOW_TEXT),r=document.createRange();
    while(it.nextNode()){
      const node=it.currentNode;
      if(node.data!==text)continue;
      const y=i=>{r.setStart(node,i);r.setEnd(node,i+1);return r.getBoundingClientRect().top};
      let left=73,right=74;
      while(left&&y(left-1)===y(73))left--;
      while(right<text.length&&y(right)===y(73))right++;
      return [left,right];
    }
  },wrapped);
  assert.ok(limits?.[0]>0&&limits[1]<wrapped.length);
  for(const left of [true,false]){
    await start(a,at(73));await step(left);
    await check(a,at(limits[left?0:1]));
  }
},{width:830,height:760});
