import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;
    window.requests=[];
    window.ipc={postMessage:raw=>{
      const m=JSON.parse(raw);
      if(m.op==='readIndex')requests.push(m);
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const trace=await p.evaluate(async()=>{
    const index=createFlowIndex({fetch(){throw Error('local-scan')}});
    const reply=(i,line)=>{
      const {first,id}=requests[i];
      acceptWindow({documentId,id,pages:[{page:first,line,breaks:3}]});
    };
    const edit=(page,text)=>pageEdits.set(page,{page,text,original:'before',offset:12,next:18,label:'untouched'});
    fileInfo.editedIndex=true;
    edit(4,'~~~rs\n');edit(205,'not part of the prefix');
    const late=index.lookup(200);
    edit(4,'# 新标题🌱\n');index.invalidate(4);
    const current=index.lookup(200);
    reply(1,52);reply(0,23);
    const rows=[await late,await current,index.get(200)];
    const incoming=index.lookup(202);
    edit(202,'more');index.invalidate(202,true);
    reply(2,75);rows.push(await incoming,index.get(202)??null);
    // No older host can mistake a request with edits for a clean read.
    const local=async page=>index.lookup(page).catch(e=>e.message);
    const fallbacks=[await local(72)];
    fileInfo.editedIndex=false;fallbacks.push(await local(211));
    fileInfo.editedIndex=true;
    edit(3,'z'.repeat(1048576));fallbacks.push(await local(211));
    pageEdits.clear();
    for(let i=1;i<=17;i++)edit(i,'a');
    fallbacks.push(await local(211));
    pageEdits.clear();edit(212,'outside');
    const clean=index.lookup(211);
    reply(3,99);rows.push(await clean);
    return {rows,fallbacks,sent:requests.map(r=>r.patches??null)};
  });
  assert.deepEqual(trace.rows,[null,{page:200,line:52,breaks:3},{page:200,line:52,breaks:3},
    {page:202,line:75},null,{page:211,line:99,breaks:3}]);
  assert.deepEqual(trace.fallbacks,Array(4).fill('local-scan'));
  const original={page:4,original:'before',text:'~~~rs\n'};
  const current={...original,text:'# 新标题🌱\n'};
  assert.deepEqual(trace.sent,[[original],[current],[current],null]);
});
console.log('Edited Mac seeks reject stale context and retain local scans for nearby, large or unsupported requests');
