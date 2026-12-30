import {test} from './browser.mjs';
import {macWideRange} from './helpers/mac-wide-range.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const {start,check,change,n,head}=await macWideRange(p,k,q,['Quartz 中文🌱 delta']);
  for(const back of [false,true]){
    const anchor={page:back?n:0,offset:7},page=back?0:n;
    const focus=offset=>({page,offset});
    const base=head.indexOf('中');
    await start(anchor,focus(base));
    await check(anchor,focus(base));
    await p.evaluate(()=>{window.verified=streamSelection.current.data.records});
    for(const [direction,delta] of [['Right',1],['Right',2],['Right',4],['Left',2],['Left',1],['Left',0],['Right',1]]){
      await k.press('Shift+Arrow'+direction);
      assert.deepEqual(await p.evaluate(()=>[streamSelection.current?.data?.records===verified,requests.splice(0)]),
        [true,[]],'a mounted endpoint must be ready without reading the old span again');
      await check(anchor,focus(base+delta));
    }
    await change(anchor,focus(base+1),back?'舟🌱':'');
  }

  // Moving over the seam drops and then reattaches one resident page.
  const anchor={page:0,offset:7},edge={page:n,offset:0};
  await start(anchor,edge);
  for(const key of ['Left','Right']){
    await k.press('Shift+Arrow'+key);
    const [point,reads]=await p.evaluate(()=>[streamSelection.current?.focus,requests.splice(0)]);
    assert.equal(point.page,key==='Left'?n-1:n);
    assert.deepEqual(reads,[]);
    await check(anchor,point);
  }

  // A stale source must never be installed by this fast path. Exercise
  // the UTF-8 limit exactly, including a four-byte grapheme at the edge.
  assert.deepEqual(await p.evaluate(()=>{
    const entry=(page,text)=>({page,text});
    const entries=Array.from({length:33},(_,i)=>entry(i,i<32?'a'.repeat(65536):'🌱!'));
    const store={total:33,pieces:[{entry:entries[32],page:32,raw:'🌱!',plain:'🌱!'}]};
    const anchor={page:0,offset:4},focus={page:32,offset:0},edits=new Map();
    const span=streamSpan.ordered(anchor,focus);
    const data=streamSpan.project(store,edits,span,entries),s={store,anchor,focus,span,data};
    const go=(item,offset)=>streamSpan.resize(item,edits,streamSpan.ordered(anchor,{page:32,offset}));
    const limit=go(s,2),full={...s,focus:limit.span.end,span:limit.span,data:limit};
    const errors=[];
    for(const [item,x] of [[s,1],[full,3]]){
      try{go(item,x)}catch(error){errors.push(error.message)}
    }
    const replaced=go({...s,store:{...store}},2);
    edits.set(8,{original:entries[8].text,text:'changed'});
    return [new TextEncoder().encode(limit.text).length,errors,replaced==null,go(s,2)==null];
  }),[2097152,['选区或原文已变化，请重新选择','选区过长，请缩小到 2 MiB 和 66 个区段以内'],true,true]);
});
