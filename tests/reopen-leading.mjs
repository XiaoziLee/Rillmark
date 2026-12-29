import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(15000);
  await p.addInitScript(()=>{
    window.messages=[];
    window.ipc={postMessage(raw){
      const msg=JSON.parse(raw);
      messages.push(msg);
      const {op,id,documentId,first,count}=msg;
      if(op==='readWindow'&&window.disk){
        readWebPages(disk,first,count).then(pages=>rillNative({type:'windowData',id,documentId,pages}));
      }else if(op==='readIndex'){
        const pages=Array.from({length:count},(_,i)=>({page:first+i}));
        const reply=()=>rillNative({type:'indexData',id,documentId,pages});
        if(window.queued)queued.push(reply);
        else queueMicrotask(reply);
      }
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(()=>{
    // Every 64-byte paragraph starts at an exact byte multiple even
    // though its normalized source uses LF. The page marker is unique.
    window.disk=new File(Array.from({length:40},(_,page)=>
      ('page-'+page+'-start').padEnd(60,'a')+'\r\n\r\n'+('b'.repeat(60)+'\r\n\r\n').repeat(1023)
    ),'阅读位置.md');
  });
  const wanted={page:30,offset:0};
  for(const delayed of [false,true]){
    for(let i=0;i<2;i++){
      const id=10+(delayed?2:0)+i;
      await p.evaluate(async({id,wanted,delayed})=>{
        window.queued=delayed?[]:null;
        const info=await readWebPage(disk,wanted.page);
        const position={start:wanted,end:wanted,backward:false,raw:false,large:true,readOnly:true};
        rillNative({type:'opened',...info,documentId:id,position,reopened:true});
      },{id,wanted,delayed});
      await p.waitForFunction(()=>flow.store?.pieces.some(b=>b.page===29)&&!flow.reading);
      if(delayed)await p.evaluate(()=>{
        const pending=queued;window.queued=null;pending.forEach(reply=>reply());
      });
      await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending')&&!flow.reading);
      await p.evaluate(()=>new Promise(go=>requestAnimationFrame(()=>requestAnimationFrame(go))));
      const result=await p.evaluate(id=>{
        closedPositions.capture();
        const hint=messages.filter(m=>m.op==='rememberSelection'&&m.documentId===id).at(-1);
        const marker=[...paper.querySelectorAll('p')].find(el=>el.textContent.includes('page-30-start'));
        return {page:fileInfo.page,point:hint?.start,readOnly:state.readOnly,dirty,editing:!!active,
          top:marker?marker.getBoundingClientRect().top-scrollPane.getBoundingClientRect().top:null};
      },id);
      assert.ok(result.top!=null&&Math.abs(result.top)<=2,JSON.stringify(result));
      assert.deepEqual(result.point,wanted);
      assert.equal(result.page,wanted.page);
      assert.ok(result.readOnly&&!result.dirty&&!result.editing);
    }
  }
});
console.log('Read-only reopen keeps the same leading paragraph at a 64 KiB seam through warm and delayed context');
