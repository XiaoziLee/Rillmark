import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;
    window.requests=[];
    window.ipc={postMessage:raw=>{
      const req=JSON.parse(raw);
      if(['readIndex','readMath'].includes(req.op))requests.push(req);
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const trace=await p.evaluate(async()=>{
    rillNative({type:'opened',documentId:7,name:'边界.md',text:'第一页'});
    fileInfo.mathIndex=fileInfo.editedIndex=true;
    const items=Array.from({length:160},(_,page)=>({page,text:'word\n\n',offset:page*PAGE,next:(page+1)*PAGE}));
    items[0].text='$$\\newcommand{\\sq}[1]{#1^2}$$\n\n';
    items[127].text='$$\nx=1\\lab';
    items[128].text='el{seam}\n$$\n\n';
    const calls=[];
    const store={total:160,pieces:[{page:128}],fetch:async(start,n)=>{
      calls.push([start,n]);return items.slice(start,start+n);
    }};
    const rows=call({op:'scanContext',pages:items.slice(0,1)}).pages;
    const math=mathIndex(store), flowIndex=createFlowIndex(store);
    const scan=()=>mathScanRequest(store,math,129);
    const send=(at=128)=>flowIndex.lookup(at);
    const deliver=({first,id},type='full')=>{
      const rows=[{page:first,breaks:3,column:2}];
      const batch={cursor:{state:{},nextPage:first},candidates:[{page:0},{page:127}]};
      const pages=type==='legacy'?rows:{rows,math:type==='full'?batch:null};
      acceptWindow({documentId,id,pages});
    };
    const finish=async(job,type)=>{
      const req=requests.shift();deliver(req,type);return [req.withMath??false,await job,!!math.hint];
    };
    const legacy=await finish(send(90),'legacy');
    const fallback=await finish(send(140),'empty');
    const cancelled=send();flowIndex.invalidate(4);
    const stale=await finish(cancelled);
    const pending=send();flowIndex.invalidate(128,true);
    const prefixOnly=await finish(pending);
    const full=await finish(send());
    const checks=[calls.length,scan().count];
    store.pieces[0].page=129;checks.push(scan().count);
    store.pieces[0].page=128;
    flowIndex.invalidate(129);checks.push(scan().count);
    // A changed lookahead during the fetch invalidates the whole batch.
    const loading=nativeMathPages({store},math,scan(),()=>true);
    flowIndex.invalidate(128);
    await loading;
    checks.push(math.next,math.count,scan().count);
    calls.length=0;
    const resumed=await finish(send());
    const bundle=scan();
    bundle.prefix.candidates=[rows[0],{...rows[0],page:127}];
    await nativeMathPages({store},math,bundle,()=>true);
    const done=[math.next,math.count,math.hint,[...math.sheets.keys()],calls,requests.length];
    const warm=await finish(send(139),'legacy');
    return {legacy,fallback,stale,prefixOnly,full,checks,resumed,done,warm};
  });
  const row=page=>({page,breaks:3,column:2});
  assert.deepEqual(trace.legacy,[false,row(90),false]);
  assert.deepEqual(trace.fallback,[true,row(140),false]);
  assert.deepEqual(trace.stale,[true,null,false]);
  assert.deepEqual(trace.prefixOnly,[true,{page:128,column:2},false]);
  assert.deepEqual(trace.full,[true,row(128),true]);assert.deepEqual(trace.resumed,trace.full);
  assert.deepEqual(trace.checks,[0,129,113,129,0,0,113]);
  assert.deepEqual(trace.done,[128,2,null,[0,127],[[0,2],[127,2]],0]);
  assert.deepEqual(trace.warm,[false,row(139),false]);
});
console.log('Mac seeks reuse exact math prefixes and reject changed lookahead, cancelled reads and older replies');
