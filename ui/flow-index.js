// Random access has a short rendering deadline. Recover context (fences, table
// headers, line numbers) in bounded batches, cancelling obsolete lookups.
function createFlowIndex(store){
  const pages=new Map(),checkpoints=new Map([[0,null]]);
  let version=0,pending=null;
  function cancel(){version++;pending=null}
  function invalidate(page,keepPrefix=false){
    if(pending&&pending.page>=page){
      // Changes within a page cannot change its incoming fence, heading
      // position or line number. A native reply may still have the old
      // break count. Web scans read the latest patch in the final batch.
      if(keepPrefix&&pending.page===page)pending.prefixOnly=true;
      else cancel();
    }
    for(const i of pages.keys())if(i>=page)pages.delete(i);
    for(const i of checkpoints.keys())if(i>page)checkpoints.delete(i);
  }
  function remember(context){
    pages.set(context.page,context);
    if(pages.size>160)pages.delete(pages.keys().next().value);
  }
  function lookup(page){
    if(pending?.page===page)return pending.promise;
    cancel();
    if(!page||pages.has(page))return Promise.resolve(pages.get(page)??null);
    const token=version;
    const job={page,from:0,next:0};
    job.promise=scan(job,token).finally(()=>{if(version===token)pending=null});
    pending=job;
    return job.promise;
  }
  function nearing(page){
    if(pending?.page!==page)return false;
    // Native indexes return in one message. Only allow a short grace
    // period for a bounded prefix. For web reads require actual progress.
    if(pending.native)return page<=256;
    const done=pending.next-pending.from,left=page+1-pending.next;
    // At least one MiB or a quarter of the requested prefix has been
    // scanned, and at most twelve MiB remain before the target.
    return left<=192&&(done>=16||left<=done*3);
  }
  async function scan(job,token){
    const {page}=job;
    if(desktop&&![...pageEdits.keys()].some(i=>i<=page)){
      job.native=true;
      const [context]=await nativeWindow(page,1,'readIndex');
      if(token!==version||context?.page!==page)return null;
      if(job.prefixOnly){
        const {breaks,...prefix}=context;
        return prefix;
      }
      remember(context);return context;
    }
    let start=0;
    for(const i of checkpoints.keys())if(i<=page&&i>start)start=i;
    job.from=start;
    let cursor=checkpoints.get(start);
    // On long web seeks, read at most 1 MiB at a time, but retain the
    // four-page WASM frame, cancellation points and math checkpoints.
    // The larger buffer lives only for these ordered batches.
    const width=!desktop&&page-start>=32?16:4;
    let records=[],frames;
    while(start<=page&&token===version){
      // A yield between batches keeps a jump to the end of a GiB file
      // cancellable and leaves headroom for scrolling, IME and resizing.
      await new Promise(resolve=>setTimeout(resolve,0));
      if(token!==version)return null;
      if(!records.length){
        frames=desktop?null:new Map();
        records=await store.fetch(start,Math.min(page-start+1,width),frames);
        if(token!==version)return null;
      }
      const batch=records.splice(0,4).map(({page,text,offset,next})=>({page,text:pageEdits.get(page)?.text??text,offset,next}));
      const result=call({op:'scanContext',pages:batch,cursor,[streamFrameData]:frames});
      for(const row of result.pages)remember(row);
      if(typeof indexMathPages==='function')indexMathPages(store,batch,result.pages,result.cursor);
      cursor=result.cursor;
      start+=batch.length;
      job.next=start;
      if(start%16===0||start===page+1){
        checkpoints.set(start,cursor);
        if(checkpoints.size>512){
          const first=checkpoints.keys();first.next();checkpoints.delete(first.next().value);
        }
      }
    }
    return token===version?pages.get(page):null;
  }
  return {lookup,invalidate,get:page=>pages.get(page),cancel,nearing};
}
