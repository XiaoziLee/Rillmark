import assert from 'node:assert/strict';
import {test} from './browser.mjs';

// The web reader earns extra time only after making enough progress.
await test(async p=>{
  const values=await p.evaluate(async()=>{
    const first={page:0,size:256*PAGE,text:'~~~rust\n'};
    let unblock,notify;
    const gate=new Promise(done=>unblock=done),arrived=new Promise(done=>notify=done);
    const store=createStreamStore(first,pageEdits,async(start,count)=>{
      if(start>=16){notify();await gate}
      return Array.from({length:count},(_,i)=>({page:start+i,text:'# heading inside code\n'}));
    });
    const index=createFlowIndex(store);
    const request=index.lookup(202);
    const initial=index.nearing(202);
    await arrived;
    const partial=index.nearing(202),other=index.nearing(35);
    unblock();
    const result=await request;
    return [initial,partial,other,result.language,index.nearing(202)];
  });
  assert.deepEqual(values,[false,true,false,'rust',false]);
});

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.queries=[];
    window.reply=({id,documentId,first})=>rillNative({
      type:'indexData',id,documentId,
      pages:[{page:first,continued:false,fence:'~~~',fenceLength:3,language:'rust'}]
    });
    window.ipc={postMessage:raw=>{
      const req=JSON.parse(raw),{op,id,documentId,first,count}=req;
      if(op==='readIndex'){
        queries.push(req);
        // Arrive after the initial 24 ms deadline, while a bounded seek
        // can still go directly from the prior view to rendered code.
        if(first===11)setTimeout(()=>reply(req),40);
      }
      if(op!=='readWindow')return;
      const pages=Array.from({length:count},(_,i)=>{
        const page=first+i;
        return {page,text:page?'# example\n\n'.padEnd(65535,'x')+'\n':'首段\n\n'.padEnd(65535,'t')+'\n',
          offset:page*65536,next:(page+1)*65536};
      });
      queueMicrotask(()=>rillNative({type:'windowData',id,documentId,pages}));
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(async()=>{
    rillNative({type:'opened',name:'延迟.md',large:true,page:0,offset:0,next:PAGE,size:400*PAGE,
      text:'首段\n\n'.padEnd(PAGE-1,'a')+'\n',documentId:10});
    window.provisional=0;
    new MutationObserver(records=>{
      for(const r of records)if(r.oldValue===null)provisional++;
    }).observe(paper,{attributes:true,attributeOldValue:true,attributeFilter:['data-context-pending']});
    await flow.jump({page:12,offset:20},undefined,false);
  });
  await q('#paper pre code.language-rust').first().waitFor();
  assert.equal(await p.evaluate(()=>provisional),0);
  assert.equal(await q('#paper h1').count(),0);
  // An unresolved long scan still exposes bounded source, never a fake
  // heading. A later navigation invalidates the suspended index reply.
  await p.evaluate(()=>flow.jump({page:320,offset:20},undefined,false));
  assert.ok(await p.evaluate(()=>provisional>0&&paper.hasAttribute('data-context-pending')));
  await p.evaluate(()=>flow.jump({page:0,offset:0}));
  await f.waitFor();
  const result=await p.evaluate(async()=>{
    reply(queries.find(req=>req.first===319));
    const field=active.field;
    const moving=flow.jump({page:20,offset:0},undefined,false);
    await new Promise(done=>setTimeout(done,5));
    field.setRangeText('新输入',0,0,'end');
    field.dispatchEvent(new InputEvent('input',{bubbles:true,data:'新输入'}));
    reply(queries.find(req=>req.first===19));
    return [await moving,field===active?.field,flow.cursor().page,dirty,pageEdits.get(0)?.text.startsWith('新输入')];
  });
  assert.deepEqual(result,[false,true,0,true,true]);
});
console.log('Cold jumps allow a near-complete index, expose stalled text and never displace new input');
