import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.log=[];
    window.rejectChunk=false;
    window.record=page=>{
      const start=page===0?'# First\n\n[go](#end)\n\n':'';
      const text=page===32?'## End':start.padEnd(65534,'x')+'\n\n';
      return {page,text,offset:page*65536,next:page*65536+text.length};
    };
    window.ipc={postMessage(raw){
      const event=JSON.parse(raw),{op,id,documentId,first,count,action,index}=event;
      log.push(event);
      if(op==='readWindow'){
        const pages=Array.from({length:count},(_,i)=>record(first+i));
        queueMicrotask(()=>rillNative({type:'windowData',id,documentId,pages}));
      }else if(op==='streamExport'){
        const ack=action==='begin'?{next:0}:action==='finish'?{name:'新页面.html'}:
          action==='cancel'?{cancelled:true}:rejectChunk?{message:'磁盘已满'}:{next:index+1};
        queueMicrotask(()=>rillNative({type:'streamExport',id,...ack}));
      }
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(()=>rillNative({type:'opened',name:'已打开.md',large:true,documentId:28,
    size:32*65536+6,...record(0)}));
  const launch=async()=>{
    await q('#export').click();await q('#export-plain').click();
    await q('#stream-export-progress').waitFor({state:'detached',timeout:20000});
  };
  await launch();
  assert.match(await q('#toast').textContent(),/已导出 新页面/);
  assert.equal(await p.evaluate(()=>{
    const events=log.filter(r=>r.op==='streamExport');
    const chunks=events.filter(r=>r.action==='write');
    const text=chunks.map(r=>r.text).join('');
    return events[0].action==='begin'&&events[0].format==='html'&&events.at(-1).action==='finish'&&
      events.every(r=>r.documentId===28)&&chunks.every((r,i)=>r.index===i&&r.text.length<=131073)&&
      text.startsWith('<!doctype html>')&&text.includes('href="#rm-section-2"')&&text.includes('>End</h2>')&&
      text.endsWith('</article></body></html>')&&!/<style\b|\sstyle=/.test(text)&&
      !log.some(r=>['exportHtml','save','savePages','draftPages','image'].includes(r.op));
  }),true);
  await p.evaluate(()=>{log.length=0;rejectChunk=true});
  await launch();
  assert.match(await q('#toast').textContent(),/磁盘已满/);
  assert.deepEqual(await p.evaluate(()=>log.filter(r=>r.op==='streamExport').map(r=>r.action)),
    ['begin','write','cancel']);
  assert.deepEqual(await p.evaluate(()=>[pageBusy,dirty,pageEdits.size]),[false,false,0]);
  // Force the second pass alone to discover an oversized block. A write
  // transaction has begun, but it may neither send this source nor finish.
  await p.evaluate(()=>{
    log.length=0;rejectChunk=false;
    const read=flow.store.fetch.bind(flow.store);
    flow.store.fetch=async (...args)=>{
      const pages=await read(...args);
      if(!log.some(e=>e.action==='write'))return pages;
      return pages.map(r=>r.page===1?{...r,text:'<!--隐藏源码-->'+'a'.repeat(150000)+'\n\n'}:r);
    };
  });
  await launch();
  assert.match(await q('#toast').textContent(),/区块发生变化/);
  assert.equal(await p.evaluate(()=>log.filter(e=>e.op==='streamExport').at(-1).action),'cancel');
  assert.equal(await p.evaluate(()=>log.some(e=>e.action==='finish'||e.text?.includes('隐藏源码'))),false);
});
console.log('Desktop unstyled HTML streams ordered chunks and aborts on write failure');
