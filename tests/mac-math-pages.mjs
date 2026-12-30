import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;
    window.waiting=[];
    window.ipc={postMessage:raw=>{
      const request=JSON.parse(raw);
      if(request.op==='readMath')waiting.push(request);
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const trace=await p.evaluate(async()=>{
    window.rillNative({type:'opened',documentId:7,name:'读数.md',text:'第一页'});
    const items=Array.from({length:160},(_,page)=>({page,text:'reading\n\n',offset:page*PAGE,next:(page+1)*PAGE}));
    items[0].text='$$\\newcommand{\\sq}[1]{#1^2}$$\n\n';
    items[15].text='$$\nx=1\\lab';
    items[16].text='el{cross}\n$$\n\n';
    const calls=[];
    const store={pieces:[],total:items.length,fetch:async(start,n)=>{
      calls.push([start,n]);return items.slice(start,start+n);
    }};
    const index=mathIndex(store);
    const request=(stop=160)=>mathScanRequest(store,index,stop);
    const unsupported=request()==null;
    fileInfo.mathIndex=true;
    const edit=(i,body='updated')=>pageEdits.set(i,{page:i,original:items[i].text,text:body,private:'discard'});
    edit(16,'el{updated}\n$$\n\n');edit(113);
    const one=request(),firstCursor=call({op:'scanContext',pages:items.slice(0,1)});
    const supply=(message,pages)=>rillNative({id:message.id,documentId:message.documentId,type:'mathData',pages});
    let alive=true;
    const run=()=>nativeMathPages({store},index,request(),()=>alive);
    // The preceding regular batch retains an uncounted last page.
    indexMathPages(store,items.slice(0,1),firstCursor.pages,firstCursor.cursor);
    const previous=[index.next,mathThrough(index),index.count];
    const background=run();
    const query=waiting.shift();
    const last=call({op:'scanContext',pages:items.slice(1,16),cursor:firstCursor.cursor});
    supply(query,{cursor:last.cursor,candidates:[last.pages.at(-1)]});
    await background;
    const middle=[index.next,mathThrough(index),index.count,index.checkpoints.has(16),
      [...index.sheets.entries()],calls.slice(),index.pending];
    // A regular scan can resume the native cursor with no duplicate.
    const following=items.slice(16,18).map(row=>({...row,text:pageEdits.get(row.page)?.text??row.text}));
    const ready=call({op:'scanContext',pages:following,cursor:index.cursor});
    indexMathPages(store,following,ready.pages,ready.cursor);
    const resumed=[mathThrough(index),index.count,ready.pages[0].page];
    // A user edit or jump during a second, nonadjacent read cancels
    // the entire reply, including the first otherwise valid candidate.
    let reads=0;
    const rawFetch=store.fetch;
    store.fetch=async(...args)=>{if(++reads===2)alive=false;return rawFetch(...args)};
    const cancelled=run();
    const next=waiting.shift();
    const reply=call({op:'scanContext',pages:items.slice(18,28),cursor:index.cursor});
    supply(next,{cursor:reply.cursor,candidates:[reply.pages[1],reply.pages[9]]});
    await cancelled;
    const stopped=[index.next,index.count,reads];
    const bad=[];
    alive=true;
    for(const [at,rows] of [[18,[]],[160,[]],[22,[22]],[22,[19,19]],[22,[21,20]],[24,[18,19,20,21,22]]]){
      const result=run().then(()=>false,()=>true);
      supply(waiting.shift(),{cursor:{state:{},nextPage:at},candidates:rows.map(page=>({page}))});
      bad.push(await result);
    }
    const later=run();alive=false;
    supply(waiting.shift(),{cursor:reply.cursor,candidates:[reply.pages[0]]});
    await later;
    pageEdits.clear();
    const limited=[];
    for(let i=20;i<37;i++)edit(i);
    limited.push(request()==null);
    pageEdits.clear();edit(25,'x'.repeat(1048576));limited.push(request()==null);
    pageEdits.clear();
    alive=true;
    const switched=run().then(()=>false,()=>true);
    const lastRequest=waiting.shift();
    window.rillNative({type:'opened',documentId:8,name:'新文稿.md',text:'独立文稿'});
    supply(lastRequest,{cursor:reply.cursor,candidates:[reply.pages[0]]});
    const isolated=[await switched,state.text,dirty,windowPending.size];
    return {unsupported,one,previous,isolated,query:[query.first,query.count,query.cursor.nextPage],
      middle,resumed,stopped,bad,limited,final:[index.next,index.count,reads]};
  });
  assert.deepEqual(trace.isolated,[true,'独立文稿',false,0]);
  assert.ok(trace.unsupported);
  assert.deepEqual(trace.one,{first:0,count:113,patches:[{page:16,original:'el{cross}\n$$\n\n',text:'el{updated}\n$$\n\n'}]});
  assert.deepEqual(trace.previous,[1,0,0]);assert.deepEqual(trace.query,[1,112,1]);
  const [next,through,n,checkpoint,groups,reads,pending]=trace.middle;
  assert.deepEqual([next,through,n,checkpoint,pending],[16,16,2,true,null]);
  assert.deepEqual(groups.map(r=>r[0]),[0,15]);
  assert.match(groups[1][1][0][0],/label\{updated\}/);
  assert.deepEqual(reads,[[1,1],[15,2]]);
  assert.deepEqual(trace.resumed,[17,2,16]);
  assert.deepEqual(trace.stopped,[18,2,2]);assert.deepEqual(trace.final,trace.stopped);
  assert.ok(trace.bad.every(Boolean));assert.deepEqual(trace.limited,[true,true]);
});
console.log('Mac math scans share checkpoints with WebKit, read the seam once and discard incomplete or stale replies');
