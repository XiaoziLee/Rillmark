import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.indexReads=[];
    window.ipc={postMessage:raw=>{
      const {op,id,documentId,first,count}=JSON.parse(raw);
      if(op==='readIndex')indexReads.push({id,documentId,first});
      if(op!=='readWindow')return;
      const pages=Array.from({length:count},(_,i)=>{
        const page=first+i;
        const text=('Context before the heading.\n\n### Chapter '+page+'\n\n'+'Paragraph.\n\n'.repeat(5000)).padEnd(65535,'x')+'\n';
        return {page,text,offset:page*65536,next:(page+1)*65536};
      });
      queueMicrotask(()=>rillNative({type:'windowData',id,documentId,pages}));
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(()=>rillNative({type:'opened',large:true,name:'chapters.md',page:0,offset:0,
    next:PAGE,size:48*PAGE,text:'# Start\n\n'.padEnd(PAGE-1,'x')+'\n',documentId:3}));
  const visit=async page=>{
    await p.evaluate(page=>headingIndex.jump({page,offset:'Context before the heading.\n\n'.length}),page);
    await q('#paper .context-pending:focus').waitFor();
    assert.equal(await p.evaluate(()=>indexReads.length),1);
  };
  const release=()=>p.evaluate(()=>{
    const {id,first,documentId}=indexReads.shift();
    rillNative({type:'indexData',id,documentId,pages:[{page:first,continued:false,fence:''}]});
  });
  await visit(12);
  await release();
  await q('#paper .heading:focus h3').waitFor();
  assert.equal(await q('#paper .heading:focus h3').textContent(),'Chapter 12');
  await visit(24);
  await q('#open').focus();
  await release();
  await q('#paper h3').filter({hasText:'Chapter 24'}).waitFor();
  assert.ok(await q('#open').evaluate(el=>el===document.activeElement));
  assert.equal(await q('#paper .context-pending').count(),0);
});
console.log('deferred heading focus follows its exact source offset without taking focus back from other controls');
