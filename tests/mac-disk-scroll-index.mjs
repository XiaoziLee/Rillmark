import {test} from './browser.mjs';
import assert from 'node:assert/strict';

// A returned prefix describes the old viewport. A thumb jump made
// in the same frame must win, including while a provisional editor exists.
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;
    const text='river '.repeat(42)+'\r\n\r\n';
    window.chunk=text.repeat(256);
    window.ipc={postMessage:raw=>{
      const {op,id,first,count,documentId}=JSON.parse(raw);
      if(op==='readIndex'){
        const done=()=>rillNative({id,documentId,type:'indexData',pages:[{page:first,fence:'',continued:false}]});
        if(first===44)window.resumeIndex=done;
        else queueMicrotask(done);
      }
      if(op==='readWindow'){
        const pages=Array.from({length:count},(_,i)=>{
          const page=first+i;
          return {page,offset:page*PAGE,next:(page+1)*PAGE,text:chunk};
        });
        queueMicrotask(()=>rillNative({id,documentId,type:'windowData',pages}));
      }
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  let id=500;
  for(const edit of [true,false])for(const end of [true,false]){
    await p.evaluate(async({edit,id})=>{
      window.resumeIndex=null;
      rillNative({type:'opened',name:'Rapids.md',large:true,page:0,offset:0,next:PAGE,
        size:64*PAGE,text:chunk,documentId:id});
      await flow.jump({page:45,offset:5},undefined,edit);
    },{edit,id:id++});
    await p.waitForFunction(()=>!!window.resumeIndex&&!flow.reading);
    assert.deepEqual(await p.evaluate(()=>[!!active,paper.hasAttribute('data-context-pending')]),[edit,true]);
    await p.evaluate(end=>{
      scrollPane.scrollTop=end?scrollPane.scrollHeight:0;
      resumeIndex();
    },end);
    await p.waitForFunction(end=>!flow.reading&&flow.store.pieces.at(end?-1:0).page===(end?63:0),end);
    await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending')&&!!paper.querySelector('p'));
    assert.deepEqual(await p.evaluate(end=>[Math.round(end?
      scrollPane.scrollHeight-scrollPane.scrollTop-scrollPane.clientHeight:scrollPane.scrollTop),
      !!active,dirty,pageEdits.size],end),[0,false,false,0]);
  }
});
