import {test} from './browser.mjs';
import {coldEdge} from './helpers/mac-cold-edge.mjs';
import assert from 'node:assert/strict';

async function setup(p,q){
  const open=await coldEdge(p,q);
  await p.evaluate(()=>{
    const old=ipc.postMessage,base=edgePage;
    window.scans=[];window.windows=[];
    ipc.postMessage=raw=>{
      const m=JSON.parse(raw);
      if(m.op==='readReferences')return scans.push(m);
      if(m.op==='readWindow')windows.push([m.first,m.count]);
      old(raw);
    };
    const head=s=>(s+'\n\n').padEnd(PAGE-2,'a')+'\n\n';
    window.edgePage=n=>n===2?head('~~~md'):n===4?head('[bay]: #Example'):
      n===6?head('~~~'):n===9?'x'.repeat(PAGE-5)+'\n\n[ba':n===10?head('y]: #Bay'):base(n);
    window.reply=(request,end,owners)=>{
      const {id,documentId,first,cursor,patches}=request;
      const input=Array.from({length:end-first},(_,i)=>{
        const page=first+i;
        return {page,text:patches.find(e=>e.page===page)?.text??edgePage(page)};
      });
      const result=call({op:'scanContext',cursor,pages:input});
      const candidates=owners.map(page=>({page,prior:result.pages[page-first-1]}));
      rillNative({type:'referenceData',id,documentId,
        pages:{cursor:result.cursor,candidates,tail:result.pages.at(-1)}});
    };
  });
  await open('[bay]: #Other\n');
  await p.evaluate(()=>{fileInfo.referenceIndex=true;windows.length=0});
}

await test(async(p,k,f,q)=>{
  await setup(p,q);
  await p.evaluate(()=>{
    pageEdits.set(10,{page:10,original:edgePage(10),text:'y]: #Changed\n\n',private:'unused'});
    window.waiting=referenceIndex.find('bay',()=>true);
    reply(scans[0],4,[]);
  });
  await p.waitForFunction(()=>scans.length===2);
  const result=await p.evaluate(async()=>{
    const req=scans[1];
    reply(req,40,[4,9,39]);
    return [(await waiting).entry.dest,scans.map(s=>s.first),Object.keys(req.patches[0]).sort(),
      windows,dirty,windowPending.size];
  });
  assert.deepEqual(result,['#Changed',[0,4],['original','page','text'],[[3,3],[8,3],[38,2]],false,0]);
});

await test(async(p,k,f,q)=>{
  await setup(p,q);
  // A large edit set exceeds the native message budget. The next batch
  // resumes from the local Markdown cursor, preserving the open fence.
  await p.evaluate(()=>{
    for(let page=0;page<9;page++)pageEdits.set(page,{page,original:edgePage(page),text:edgePage(page)+'new\n\n'});
    window.waiting=referenceIndex.find('bay',()=>true);
  });
  await p.waitForFunction(()=>scans.length===1);
  const result=await p.evaluate(async()=>{
    const request=scans[0];
    reply(request,40,[4,9,39]);
    return [request.first,request.cursor.nextPage,request.patches.length,(await waiting).entry.dest];
  });
  assert.deepEqual(result,[4,4,5,'#Bay']);
});

await test(async(p,k,f,q)=>{
  await setup(p,q);
  const result=await p.evaluate(async()=>{
    const rejected=[];
    for(const owners of [[4,4],[6,5],[4,8],[1,2,3,4,5]]){
      const work=referenceIndex.find('bay',()=>true).then(()=>false,()=>true);
      reply(scans.at(-1),8,owners);
      rejected.push(await work);
    }
    const late=referenceIndex.find('bay',()=>true).catch(()=>null);
    const request=scans.at(-1);
    loadFile({name:'Other.md',text:'Other [water][bay]'});
    reply(request,8,[4]);
    await late;
    return [rejected,windows,windowPending.size,state.text,dirty,!!referenceIndex.select('[bay]')];
  });
  assert.deepEqual(result,[[true,true,true,true],[],0,'Other [water][bay]',false,false]);
});
console.log('Mac reference scans preserve fences and edits across local checkpoints and discard invalid and obsolete replies');
