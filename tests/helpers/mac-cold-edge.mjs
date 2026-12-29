// The visible bytes arrive first. Release the document prefix explicitly.
export async function coldEdge(p,q){
  await p.addInitScript(()=>{
    window.__rillMac=true;
    // A refetch after eviction must return the same bytes as the initial open.
    window.edgePage=page=>page===0?'Start.\n\n'.repeat(PAGE/8):page===39?window.tail:
      'line.\n\n'.padEnd(62,'a').concat('\n\n').repeat(1024);
    window.ipc={postMessage:raw=>{
      const {op,id,documentId,first,count}=JSON.parse(raw);
      if(op==='readIndex')window.indexReply=()=>rillNative({type:'indexData',id,documentId,
        pages:[{page:first,continued:false,fence:'',fenceLength:0,language:''}]});
      if(op!=='readWindow')return;
      const pages=Array.from({length:count},(_,i)=>{
        const page=first+i;
        const text=window.edgePage(page);
        return {page,text,offset:page*65536,next:page*65536+new TextEncoder().encode(text).length};
      });
      queueMicrotask(()=>rillNative({type:'windowData',id,documentId,pages}));
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  return async (tail,i=0)=>{
    await p.evaluate(({i,tail})=>{
      window.tail=tail;window.indexReply=null;
      rillNative({type:'opened',name:'末页.md',large:true,page:0,offset:0,next:PAGE,
        size:39*PAGE+new TextEncoder().encode(tail).length,text:window.edgePage(0),documentId:71+i});
    },{i,tail});
  };
}
