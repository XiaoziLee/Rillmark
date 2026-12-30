// A request from visible text walks the original file in order. A pending
// read never changes the viewport or invalidates its edit or IME session.
const referenceIndex=(()=>{
  const mac=desktop&&window.__rillMac===true;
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
  function consume(job,page,meta,records){
    const plain=i=>{
      const record=records[i-records[0].page];
      return record?pagePlain(pageEdits.get(i)?.text??record.text,i):'';
    };
    const source=plain(page),next=plain(page+1);
    // The opening bracket owns the definition, even when its label ends
    // on the next page. Keep the same lookahead used for destinations.
    if(source.includes(']:')||source.endsWith(']')&&next.startsWith(':')||
       source.includes('[')&&next.slice(0,16384).includes(']:')){
      const prior=plain(page-1);
      let extra=next.slice(0,16384);
      if(/[\ud800-\udbff]/.test(extra.at(-1)))extra=extra.slice(0,-1);
      const rows=call({op:'scanReferences',text:prior+source+extra,meta,last:page+1===job.store.total});
      for(const row of rows){
        const start=row.start-prior.length;
        if(start<0||start>=source.length)continue;
        // Keep only values, never positions that would drift while
        // typing in an unrelated paragraph earlier on this page.
        job.entries.add({label:row.label,dest:row.dest,title:row.title});
      }
    }
  }
  async function localBatch(job){
    const {store,page}=job;
    const records=await store.fetch(page,Math.min(4,store.total-page));
    if(!valid(job))return;
    const input=records.map(({page,text})=>({page,text:pageEdits.get(page)?.text??text}));
    const {pages,cursor}=call({op:'scanContext',cursor:job.cursor,pages:input});
    const candidates=[];
    for(const [i,{page,text}] of input.entries()){
      if(text.includes('[')&&(text.includes(']:')||text.endsWith(']')||
          !input[i+1]||input[i+1].text.slice(0,16384).includes(']:')))
        candidates.push({page,prior:pages[i-1]});
    }
    return {cursor,candidates,tail:pages.at(-1)};
  }
  async function batch(job){
    if(job.source!==null){
      job.entries.collect(job.source);job.done=true;return;
    }
    const {store,page}=job;
    const count=Math.min(128,store.total-page);
    const patches=mac&&fileInfo.referenceIndex===true&&page>=(job.localUntil??0)&&scanPatches(page,count);
    const reply=patches?await nativeWindow(page,count,'readReferences',{patches,cursor:job.cursor}):
      await localBatch(job);
    if(!valid(job))return;
    const {cursor,candidates,tail}=reply,next=cursor?.nextPage;
    if(!Number.isSafeInteger(next)||next<=page||next>page+count-Number(!!patches&&page+count<store.total)||
       !cursor.state||tail?.page!==next-1||!Array.isArray(candidates)||candidates.length>4||
       candidates.some(({page:n,prior},i)=>!Number.isSafeInteger(n)||n<page||n>=next||
         (i&&candidates[i-1].page>=n)||(n>page?prior?.page!==n-1:n&&job.tail?.page!==n-1)))
      throw Error('无效的引用链接索引');
    for(const {page:n,prior} of candidates){
      // Reuse the store's three-page neighbourhood, including edits made
      // while this batch was in flight. A new definition resets the job.
      const first=Math.max(0,n-1);
      const records=await store.fetch(first,Math.min(store.total,n+2)-first);
      if(!valid(job))return;
      consume(job,n,n===page?job.tail:prior,records);
    }
    if(patches&&candidates.length===4&&next-page<=8)job.localUntil=next+32;
    job.delay=patches&&!candidates.length?0:12;
    job.cursor=cursor;job.tail=tail;job.page=next;job.done=next===store.total;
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
    const waiting=job.waiting;job.waiting=new Set();
    const refresh=active?.field&&waiting.delete(active)&&active.field.isConnected;
    if(refresh){
      // Do not replace the textarea, its selection, or a marked IME span.
      // localInline also defers painting while the pointer owns a drag.
      active.inlineLayout=null;
      localInline.schedule();
    }
    const cache=mathWindow;
    if(!waiting.size||!cache||!liveMathWindow(cache))return;
    const restore=mac?flow.holdField():null;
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
    restore?.();
  }
  function schedule(job,delay){
    if(job.timer||job.error||!valid(job))return;
    job.timer=setTimeout(async()=>{
      job.timer=null;
      if(!valid(job))return;
      for(const [run,request] of job.watch){
        if(!run.node?.isConnected||(request.field?run!==active||run.field.value!==request.text:
            !liveMathWindow(request.cache)))job.watch.delete(run);
      }
      if(!job.watch.size)return;
      if(composing||pageBusy||switching)return schedule(job,100);
      try{
        if(!job.done)await advance(job);
        if(!valid(job))return;
        for(const [run,{needed,field,text}] of job.watch){
          if(field&&(run!==active||run.field.value!==text)){job.watch.delete(run);continue}
          for(const id of needed){
            if(job.entries.get(id)){needed.delete(id);job.waiting.add(run)}
          }
          if(job.done||!needed.size)job.watch.delete(run);
        }
        repaint(job);
        if(job.watch.size&&!job.done)schedule(job,job.delay);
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
      const needed=missing(job,text);
      if(needed.size){job.watch.set(run,{cache,needed});schedule(job,90)}
    }
  }
  function missing(job,text){
    const needed=new Set();
    // Ignore inline destinations, footnotes, task checkboxes and definitions.
    // A full reference requests only its second bracketed label.
    for(const match of text.matchAll(/\[([^\[\]\n]{1,999})\](?:\[([^\[\]\n]{0,999})\]|(?![:(]))/gu)){
      const id=(match[2]||match[1]).trim();
      if(!id||id.startsWith('^')||job.entries.get(id)||
         !match[2]&&match[2]!==''&&(/^[xX]$/.test(id)||match.index&&text[match.index-1]==='\\'))continue;
      needed.add(id);
    }
    return needed;
  }
  function editing(owner,{source,runs}){
    if(!mac||!state.large&&!state.dense||state.raw||!source.includes('[')||sourceFragment(owner.block))return;
    const job=catalog();
    if(job.done||job.error)return;
    // A visible editor can outlive its original window. Its watch belongs
    // to this exact field and spelling, independent of the reader's cache.
    let text='',at=0;
    for(const r of runs??[]){
      if(r.tag!=='math'&&r.tag!=='code')continue;
      text+=source.slice(at,r.start)+' ';at=r.end;
    }
    const needed=missing(job,text+source.slice(at));
    if(needed.size){
      job.watch.set(owner,{field:true,text:source,needed});schedule(job,90);
    }else job.watch.delete(owner);
  }
  function changed(start,end,value,typing,next){
    if(!current)return;
    // The only reusable edit is one complete isolated line of prose.
    // A changed delimiter, definition, paragraph boundary, or an edit
    // through another command must invalidate all cached resolutions.
    const prose=s=>s.length<=8192&&/^(?:[\p{L}\p{N}\p{Extended_Pictographic}]|!?\[)/u.test(s)&&
      !/[\r\n]/.test(s)&&!s.includes(']:');
    if(!mac||!valid(current)||state.raw||active?.block?.kind!=='paragraph'||sourceFragment(active.block)||
       start!==active.start||end!==active.end||
       (start?start<2||!state.text.startsWith('\n\n',start-2):flow.store.pieces[0].page!==0)||
       (end<state.text.length?!state.text.startsWith('\n\n',end):flow.store.pieces.at(-1).page!==flow.store.total-1)||
       !prose(state.text.slice(start,end))||!prose(value))return reset();
    if(state.dense)current.source=next;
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
  hooks.start.push(()=>{
    pageReset.push(reset);resetHooks.push(reset);
    pageChanged.push((change,replay,origin)=>{
      if(origin!=='field'||change.changes.length!==1)reset();
    });
    hooks.changes.push(changed);
  });
  return {visible,editing,select,find};
})();
