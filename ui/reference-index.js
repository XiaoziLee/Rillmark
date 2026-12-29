// A request from visible text walks the original file in order. A pending
// read never changes the viewport or invalidates its edit or IME session.
const referenceIndex=(()=>{
  let current;
  function reset(){
    if(current){clearTimeout(current.timer);clearTimeout(current.repaint);current=null}
  }
  const valid=job=>job&&job===current&&job.store===flow.store&&job.file===fileInfo&&
    (state.large?job.source===null:state.dense&&job.source===state.text);
  function catalog(){
    if(!valid(current)){
      reset();
      current={store:flow.store,file:fileInfo,source:state.large?null:state.text,
        entries:referenceDefinitions(),page:0,watch:new Map(),waiting:new Set()};
    }
    return current;
  }
  function consume(job,following){
    const {previous,here}=job;
    if(!here)return;
    const {page,source}=here;
    const next=following?.source??'';
    if(source.includes(']:')||source.endsWith(']')&&next.startsWith(':')){
      const prior=previous?.source||'';
      let extra=next.slice(0,16384);
      if(/[\ud800-\udbff]/.test(extra.at(-1)))extra=extra.slice(0,-1);
      const rows=call({op:'scanReferences',text:prior+source+extra,meta:previous?.meta??here.meta,last:!following});
      for(const row of rows){
        const start=row.start-prior.length;
        if(start<0||start>=source.length)continue;
        job.entries.add({...row,page,start,end:row.end-prior.length});
      }
    }
    job.previous=here;
  }
  async function batch(job){
    if(job.source!==null){
      job.entries.collect(job.source);job.done=true;return;
    }
    const {store,page}=job;
    const records=await store.fetch(page,Math.min(4,store.total-page));
    if(!valid(job))return;
    const input=records.map(({page,text})=>({page,text:pageEdits.get(page)?.text??text}));
    const {pages,cursor}=call({op:'scanContext',cursor:job.cursor,pages:input});
    job.cursor=cursor;
    for(const [i,{page,text}] of input.entries()){
      const following={page,source:pagePlain(text,page),meta:pages[i]};
      consume(job,following);job.here=following;
    }
    job.page+=input.length;
    if(job.page>=store.total){
      consume(job);job.done=true;job.here=job.previous=null;
    }
  }
  function advance(job){
    return job.pending??=batch(job).finally(()=>job.pending=null);
  }
  function repaint(job){
    if(!valid(job)||!job.waiting.size)return;
    clearTimeout(job.repaint);
    if(composing||pageBusy||switching||!getSelection().isCollapsed){
      job.repaint=setTimeout(()=>repaint(job),100);return;
    }
    const cache=mathWindow;
    if(!cache||!liveMathWindow(cache))return;
    const waiting=job.waiting;job.waiting=new Set();
    cache.groups=null;
    for(const run of waiting){
      if(!run.node?.isConnected||!cache.runs.includes(run))continue;
      const blocks=renderMathRun(run,cache.runs,cache.store,cache.meta);
      for(const b of run.items??[]){
        if(b===active?.block||!b.node?.isConnected)continue;
        const next=blocks.find(row=>row.start+run.start===b.start&&row.end+run.start===b.end&&row.kind===b.kind);
        if(next&&next.html!==b.html){b.html=next.html;renderBlock(b.node,b)}
      }
    }
  }
  function schedule(job,delay){
    if(job.timer||job.error||!valid(job))return;
    job.timer=setTimeout(async()=>{
      job.timer=null;
      if(!valid(job))return;
      for(const [run,request] of job.watch){
        if(!run.node?.isConnected||!liveMathWindow(request.cache))job.watch.delete(run);
      }
      if(!job.watch.size)return;
      if(composing||pageBusy||switching)return schedule(job,100);
      try{
        if(!job.done)await advance(job);
        if(!valid(job))return;
        for(const [run,{needed}] of job.watch){
          for(const id of needed){
            if(job.entries.get(id)){needed.delete(id);job.waiting.add(run)}
          }
          if(job.done||!needed.size)job.watch.delete(run);
        }
        repaint(job);
        if(job.watch.size&&!job.done)schedule(job,12);
      }catch(e){
        if(valid(job)){job.error=e;notify('引用链接读取失败 · '+e.message)}
      }
    },delay);
  }
  function visible(cache,run,text,blocks){
    if(!liveMathWindow(cache))return;
    // Only parsed Markdown can ask for an external definition. TeX macro
    // arity, root indices and literal array subscripts can otherwise scan
    // every byte of a large file just by appearing in the first viewport.
    if(blocks.some(literal)){
      text=blocks.filter(b=>!literal(b)).map(b=>text.slice(b.start,b.end)).join('\n');
      if(!text.includes('['))return;
    }
    const job=catalog();
    if(!job.done&&!job.error&&!job.watch.has(run)){
      const needed=new Set();
      // Ignore inline destinations, footnotes, task checkboxes and definitions.
      // A full reference requests only its second bracketed label.
      for(const match of text.matchAll(/\[([^\[\]\n]{1,999})\](?:\[([^\[\]\n]{0,999})\]|(?![:(]))/gu)){
        const id=(match[2]||match[1]).trim();
        if(!id||id.startsWith('^')||job.entries.get(id)||
           !match[2]&&match[2]!==''&&(/^[xX]$/.test(id)||match.index&&text[match.index-1]==='\\'))continue;
        needed.add(id);
      }
      if(needed.size){job.watch.set(run,{cache,needed});schedule(job,90)}
    }
  }
  function literal(block){
    return block.literalBrackets||['math','code','html','metadata','reference'].includes(block.kind);
  }
  function select(text){return valid(current)?current.entries.select(text):undefined}
  async function find(label,alive){
    const job=catalog();
    while(valid(job)&&alive()){
      const entry=job.entries.get(label);
      if(entry||job.done)return {entry};
      if(job.error)throw job.error;
      await advance(job);
      if(!job.done)await new Promise(resolve=>setTimeout(resolve,0));
    }
  }
  hooks.start.push(()=>{pageReset.push(reset);pageChanged.push(reset);hooks.changes.push(reset);resetHooks.push(reset)});
  return {visible,select,find};
})();
