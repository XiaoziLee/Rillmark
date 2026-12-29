// The large-file path searches source text without materializing the file.
// Match coordinates refer to normalized text in each fixed source page.
async function scanRegexWindows(request,total,read){
  const {id,page:origin,query,insensitive,whole,reverse}=request;
  // A collapsed selection has no end to advance to. Move past exactly
  // one scalar before the next pass, or past EOF to allow a full wrap.
  let start=request.start;
  if(request.resumeEmpty&&!reverse){
    const text=await read(origin);
    start+=text.codePointAt(start)>65535?2:1;
  }
  const scan=(text,left,suffix,more,lo,hi,eof=false,adjacent=false)=>call({op:'batchReplace',batch:{
    text,left,suffix,more,eof,adjacent,query,insensitive,whole,regex:true,scan:{lo,hi,reverse}
  }}).hit;
  scan('','','',false,0,0);
  // A backwards search retains the last result of a forward pass. Starting
  // independently on the right page could return only the tail of e.g. \d+.
  for(const wrapped of [false,true]){
    const after=reverse===wrapped,begin=after?origin:0,stop=after?total:origin+1;
    let prior='',skip=0,selected=null;
    // Rust's global iterator omits an empty match at the exact end of
    // a nonempty match. Carry that boundary through skipped/empty windows.
    let adjacent=!!request.resumeMatch&&!reverse&&after;
    if(begin&&start===0){
      for(let j=begin-1;j>=0&&!prior;j--)prior=lastSearchScalar(await read(j));
    }
    for(let page=begin;page<stop;page++){
      const text=await read(page),left=prior;
      if(text)prior=lastSearchScalar(text);
      const lo=Math.max(skip,after&&page===origin?start:0);
      const hi=!after&&page===origin?Math.min(text.length,start):text.length;
      skip=Math.max(0,skip-text.length);
      // Non-final right edges belong to the next window. Search EOF
      // exactly once, including a final empty page left by a deletion.
      const eof=page===total-1&&(after||start>text.length);
      if(lo>hi||(lo===hi&&!eof))continue;
      const {suffix,more,edges}=await regexAhead(page,total,read);
      const hit=scan(text,left,suffix,more,lo,hi,eof,adjacent);
      adjacent=!!hit&&hit.end>hit.start&&hit.end>=text.length;
      if(!hit)continue;
      let endPage=page,end=hit.end;
      if(end>text.length){
        skip=end-text.length;
        let before=0;
        for(const [candidate,edge] of edges){
          if(skip<=edge){endPage=candidate;end=skip-before;break}
          before=edge;
        }
        if(endPage===page||endPage-page>=15)throw Error('匹配跨越过多编辑区段，请缩小查找范围');
      }
      selected={id,wrapped,hit:{page,start:hit.start,endPage,end,matched:(text+suffix).slice(hit.start,hit.end)}};
      if(!reverse)return selected;
    }
    if(selected)return selected;
  }
  return {id,hit:null};
}
async function webScan(request,valid){
  const {query,page:origin,start,reverse,insensitive,whole}=request;
  const store=flow.store,count=store.total,look=searchLookahead(query,insensitive,whole);
  const cache=new Map();
  let last=performance.now();
  // A first-page hit needs no speculative I/O. On longer literal scans
  // batch File.slice() calls in the direction of travel. Retain at most
  // the stream store's 12 raw pages, separate from normalized neighbours.
  let batch=[],width=4,first=0;
  async function unedited(page){
    if(request.regex)return (await store.fetch(page,Math.min(4,count-page)))[0].text;
    if(desktop||page===origin||!width)return (await store.fetch(page,1))[0].text;
    if(page<first||page>=first+batch.length){
      first=reverse?Math.max(0,page-width+1):page;
      const size=reverse?page-first+1:Math.min(width,count-page);
      batch=[];
      try{
        batch=await store.fetch(first,size);
        width=Math.min(width*2,12);
      }catch(error){
        // A damaged page ahead of this one must not hide an earlier hit.
        // Retry in search order, reporting failures only on demand.
        if(size===1||!valid())throw error;
        width=0;
        return (await store.fetch(page,1))[0].text;
      }
    }
    return batch[page-first].text;
  }
  async function read(page){
    if(performance.now()-last>14){
      await new Promise(resolve=>setTimeout(resolve,0));last=performance.now();
    }
    if(!valid())throw Error('已取消');
    if(cache.has(page))return cache.get(page);
    const edit=pageEdits.get(page);
    const raw=edit?edit.text:await unedited(page);
    if(!valid())throw Error('已取消');
    const str=pagePlain(raw,page);
    if(cache.size>2)cache.delete(cache.keys().next().value);
    cache.set(page,str);
    return str;
  }
  if(request.regex)return scanRegexWindows(request,count,read);
  for(let step=0;step<=count;step++){
    const page=(origin+count+(reverse?-step:step))%count;
    const text=await read(page);
    const length=text.length;
    const lo=step===(reverse?count:0)?start:0;
    const hi=step===(reverse?0:count)?Math.min(start,length):length;
    if(lo>=hi)continue;
    if(!insensitive&&!text.includes(query[0]))continue;
    const edges=[[page,length]];
    let left='',suffix='';
    if(whole&&!lo){
      for(let j=page-1;j>=0&&!left;j--)left=lastSearchScalar(await read(j));
    }
    const stop=hi+look-length;
    if(stop>0&&(insensitive||text.indexOf(query[0],Math.max(0,length-look))!==-1)){
      for(let j=page+1;suffix.length<stop&&j<count;j++){
        suffix+=searchHead(await read(j),stop-suffix.length);
        edges.push([j,length+suffix.length]);
      }
    }
    let pos,end;
    if(insensitive||whole){
      const {hit}=call({op:'batchReplace',batch:{text,query,left,suffix,insensitive,whole,scan:{lo,hi,reverse}}});
      if(!hit)continue;
      pos=hit.start;end=hit.end;
    }else{
      const body=text+suffix;
      pos=reverse?body.lastIndexOf(query,hi-1):body.indexOf(query,lo);
      end=pos+query.length;
    }
    if(pos<lo||pos>=hi)continue;
    let before=0;
    for(const [endPage,edge] of edges){
      if(end<=edge){
        return {id:request.id,hit:{page,start:pos,endPage,end:end-before,matched:(text+suffix).slice(pos,end)},
          wrapped:step===count||(reverse?page>origin:page<origin)};
      }
      before=edge;
    }
  }
  return {id:request.id,hit:null};
}

const longSearch=(()=>{
  let seq=0,request=null,hit=null,batch=null;
  const panel=document.createElement('div');
  panel.id='page-search';
  panel.setAttribute('role','search');
  panel.setAttribute('aria-label','大文件查找与替换');
  const query=document.createElement('input');
  query.type='search';
  query.placeholder='全文查找';
  query.setAttribute('aria-label','大文件全文查找');
  query.maxLength=4096;
  const replacement=document.createElement('input');
  replacement.title=replacementHelp();
  replacement.placeholder='替换为';
  replacement.setAttribute('aria-label','替换为');
  replacement.type='text';
  for(const input of [query,replacement]){
    input.spellcheck=false;input.autocomplete='off';input.autocapitalize='off';
  }
  const label=document.createElement('output');
  label.setAttribute('aria-live','polite');
  const preview=document.createElement('div');
  preview.className='match-source';
  preview.setAttribute('role','note');
  preview.setAttribute('aria-label','匹配位置的 Markdown 源码');
  preview.hidden=true;
  const highlights=typeof Highlight==='function'&&globalThis.CSS?.highlights;
  const observer=new MutationObserver(highlight);
  function clearPreview(){
    if(preview.hidden)return;
    observer.disconnect();
    if(highlights)highlights.delete('page-match');
    preview.hidden=true;
    preview.replaceChildren();
  }
  function highlight(){
    if(!highlights)return;
    highlights.delete('page-match');
    if(preview.hidden)return;
    const span=selectedHit();
    if(!span)return;
    const ranges=[];
    for(const block of blocks){
      const a=Math.max(span.start,block.start),b=Math.min(span.end,block.end);
      if(a>=b||!block.node?.isConnected)continue;
      const range=streamHighlight.fragment(block,a,b);
      if(range&&range.toString()===state.text.slice(a,b))ranges.push(range);
    }
    if(ranges.length)highlights.set('page-match',new Highlight(...ranges));
  }
  // Reading mode never creates an editable field. Keep the typeset DOM
  // intact and show even invisible markers or empty regex hits literally.
  function revealSource({start,end}){
    const source=state.text;
    let a=Math.max(0,start-32),b=Math.min(source.length,end+32);
    if(/[\udc00-\udfff]/.test(source[a]))a--;
    if(/[\udc00-\udfff]/.test(source[b]))b++;
    const mark=document.createElement('mark');
    mark.textContent=source.slice(start,end);
    if(!mark.textContent)mark.setAttribute('aria-label','零宽匹配');
    preview.replaceChildren((a?'…':'')+source.slice(a,start),mark,source.slice(end,b)+(b<source.length?'…':''));
    preview.hidden=false;
    preview.scrollTop=Math.max(0,mark.offsetTop-24);
    if(highlights){
      highlight();
      // A delayed context read or a scroll may remount the same result.
      observer.observe(paper,{childList:true,subtree:true});
    }
  }
  const command=(text,desc,cb)=>{
    const el=document.createElement('button');
    el.textContent=text;el.title=desc;el.setAttribute('aria-label',desc);el.onclick=cb;
    return el;
  };
  const one=command('替换','替换当前匹配',replaceOne);
  one.disabled=true;
  const options=document.createElement('div');
  options.className='page-options';
  const pressed=el=>el.getAttribute('aria-pressed')==='true';
  const option=(text,title,on)=>{
    const el=command(text,title,()=>{
      if(pageBusy)return;
      el.setAttribute('aria-pressed',String(!pressed(el)));
      invalidate();
    });
    el.setAttribute('aria-pressed',String(on));
    options.append(el);
    return el;
  };
  const sensitive=option('区分大小写','区分大小写',true);
  const whole=option('整词','全字匹配',false);
  const regex=option('.*','正则表达式',false);
  regex.id='page-regex';
  const settings=()=>({insensitive:!pressed(sensitive),whole:pressed(whole),regex:pressed(regex)});
  const stop=command('取消查找','取消查找',()=>{
    if(request){invalidate();label.textContent='已取消查找';query.focus()}
  });
  stop.id='page-find-cancel';
  options.append(stop);
  const hint=document.createElement('small');
  hint.textContent='正则每处限 8 KiB，支持行首 ^、行尾 $ 和单词边界。替换可用 $0、$1、$name 和 $$。';
  const actions=document.createElement('div');
  const all=command('全部替换','全部替换',replaceAll);
  all.id='page-replace-all';
  const cancel=command('取消替换','取消替换',cancelBatch);
  cancel.id='page-replace-cancel';
  actions.append(one,all,cancel);
  panel.append(query,command('↑','上一个结果',()=>run(true)),command('↓','下一个结果',()=>run(false)),
    command('×','关闭全文查找',close),replacement,actions,options,label,preview,hint);
  function invalidate(){
    if(request?.native){
      try{send('cancelFindPages',{id:request.id})}catch{}
    }
    clearPreview();
    seq++;request=null;hit=null;label.textContent='';one.disabled=true;refresh();
  }
  function close(){
    cancelBatch();
    invalidate();panel.remove();active?.field?.focus({preventScroll:true});
  }
  function open(){
    if(pageBusy||!state.large||!flow.store||streamInput.hold())return;
    const field=active?.field;
    const selected=field?.value.slice(field.selectionStart,field.selectionEnd);
    if(!pressed(regex)&&selected&&!selectedHit()&&!selected.includes('\n')&&selected.length<4097&&selected!==query.value){
      invalidate();query.value=selected;
    }
    if(!panel.isConnected)document.body.append(panel);
    refresh();
    query.focus();query.select();
  }
  // A new view may have been bound since the result was found. Check both
  // endpoint mappings and the selected text before reusing its coordinates.
  function selectedHit(){
    const field=active?.field;
    if(!hit||!flow.store||hit.reading!==state.readOnly)return null;
    const start=flow.store.local(hit.from),end=flow.store.local(hit.to);
    if(start==null||end==null||end<start)return null;
    if(!hit.reading&&(!field||start!==active.start+field.selectionStart||end!==active.start+field.selectionEnd))return null;
    if(state.text.slice(start,end)!==hit.matched)return null;
    return {start,end};
  }
  function refresh(){
    if(!panel.isConnected)return;
    if(hit&&state.readOnly!==hit.reading)return invalidate();
    replacement.hidden=actions.hidden=state.readOnly;
    query.disabled=replacement.disabled=pageBusy;
    sensitive.disabled=whole.disabled=regex.disabled=pageBusy;
    stop.hidden=!request;
    hint.hidden=!pressed(regex);
    one.hidden=all.hidden=!!batch;
    cancel.hidden=!batch;
    all.disabled=pageBusy||state.readOnly||!!request;
    one.disabled=pageBusy||state.readOnly||!!request||!selectedHit();
  }
  function cancelBatch(){
    if(!batch)return;
    batch=null;
    lockPage(false);
    label.textContent='已取消替换，未应用更改';
  }
  function replaceAll(){return replaceBatch(null)}
  async function replaceBatch(only){
    if(request||batch||pageBusy||!state.large||state.readOnly||composing||!flow.store)return;
    if(!query.value){open();return}
    if(!pressed(regex)&&pressed(sensitive)&&query.value===replacement.value){label.textContent='替换内容未变';return}
    const store=flow.store,point=only?.from??flow.cursor();
    if(!only)invalidate();
    const generation=seq,word=query.value,value=replacement.value;
    const job=batch={};
    const valid=()=>job===batch&&store===flow.store&&pageBusy&&generation===seq&&
      word===query.value&&value===replacement.value&&(!only||only===hit&&!!selectedHit());
    lockPage(true);
    const progress=(percent,count)=>{label.textContent='正在查找 '+percent+'% · '+count+' 处'};
    progress(0,0);
    try{
      const {changes,count,found,caret}=await prepareReplacements({store,edits:pageEdits,...settings(),
        query:word,value,only,valid,progress});
      if(!valid())throw Error('选区或文稿已变化，未应用更改');
      if(!changes.length){label.textContent=found?'替换内容未变':'未找到匹配内容';return}
      // Commit only once all reads and budget checks have succeeded. Reuse
      // the normal edit path for invalidation, undo and native drafts.
      restoreEdits(pageEdits,changes,'after');
      const to={...point,offset:caret??point.offset},local=pageEdits.get(point.page);
      const changed=changes.find(c=>c.page===point.page);
      if(changed){
        const text=pagePlain(local?.text??changed.original,point.page);
        to.offset=Math.min(to.offset,text.length);
        if(/[\udc00-\udfff]/.test(text.charAt(to.offset)))to.offset++;
      }
      const transaction={changes,from:point,to,typing:false,added:0,removed:0};
      if(only)transaction.selection={
        before:{start:only.from,end:only.to,direction:'none'},
        after:{start:to,end:to,direction:'none'}
      };
      pageChanged.forEach(fn=>fn(transaction));
      batch=null;
      lockPage(false);
      flow.jump(to,to,true,undefined,{keepRange:!!only});
      label.textContent='已替换 '+count+' 处';
    }catch(error){
      if(job===batch)label.textContent=error.message;
    }finally{
      if(job===batch){batch=null;lockPage(false)}
    }
  }
  function replaceOne(){
    if(request||pageBusy||!state.large||state.readOnly||composing)return;
    const range=selectedHit();
    if(!range){label.textContent='请先定位要替换的内容';refresh();return}
    if(pressed(regex))return replaceBatch(hit);
    if(hit.matched===replacement.value){label.textContent='替换内容未变';return}
    const {start,end}=range,value=replacement.value;
    const caret=start+value.length;
    editCommands.record([start,end,'none'],[caret,caret,'none'],()=>replaceRange(start,end,value));
    draw(caret,caret,{keepRange:true});
    label.textContent='已替换 1 处';
  }
  async function result(reply){
    if(!request||request.id!==reply.id)return;
    const id=reply.id;
    try{
      if(!state.large||pageBusy)return;
      if(reply.message){label.textContent=reply.message;return}
      if(!reply.hit){label.textContent='未找到匹配内容';return}
      const {page,start,endPage,end}=reply.hit;
      const from={page,offset:start},to={page:endPage,offset:end};
      // Even a zero-width regexp hit must remain in source coordinates.
      const reading=state.readOnly;
      const valid=()=>seq===id&&reading===state.readOnly;
      const moved=await flow.jump(from,to,!reading,valid,{keepRange:true});
      if(!valid()||!state.large||pageBusy)return;
      if(!moved){label.textContent='无法定位匹配内容';return}
      hit={from,to,matched:reply.hit.matched??request.query,reading};
      if(reading){
        const span=selectedHit();
        if(!span){hit=null;label.textContent='文稿已变化，请重新查找';return}
        revealSource(span);
      }
      label.textContent=reply.wrapped?'已循环 · 找到匹配内容':'找到匹配内容';
    }catch(error){
      if(seq===id)label.textContent=error.message;
    }finally{
      if(seq===id){request=null;refresh()}
    }
  }
  function run(reverse){
    if(request||pageBusy||!state.large||!flow.store||streamInput.hold())return;
    if(!query.value){open();return}
    if(new TextEncoder().encode(query.value).length>4096){
      label.textContent='搜索词超过 4096 字节';return;
    }
    const selected=selectedHit();
    const resumeEmpty=!!selected&&hit.matched==='';
    const resumeMatch=!!selected&&!resumeEmpty;
    const point=selected?(reverse?hit.from:hit.to):flow.cursor(reverse);
    const id=++seq;
    hit=null;clearPreview();
    request={id,query:query.value,page:point.page,start:point.offset,reverse};
    refresh();
    label.textContent='查找中…';
    const opts=settings();
    if(desktop&&!opts.insensitive&&!opts.whole&&!opts.regex){
      try{
        send('findPages',{request:{...request,patches:sortedPatches().map(({page,original,text})=>({page,original,text}))}});
        if(request?.id===id)request.native=true;
      }catch(error){result({id,message:error.message})}
    }else webScan({...request,...opts,resumeEmpty,resumeMatch},()=>id===seq).then(result).catch(e=>result({id,message:e.message}));
  }
  query.oninput=invalidate;
  pageReset.push(()=>{batch=null;invalidate();query.value=replacement.value='';panel.remove()});
  pageChanged.push(invalidate);
  hooks.start.push(()=>{
    const trigger=button('header nav:last-child','查找','全文查找与替换 (⌘F / Ctrl+F)',open,'scan-file');
    trigger.hidden=true;
    document.addEventListener('selectionchange',refresh);
    hooks.status.push(()=>{trigger.hidden=!state.large;trigger.disabled=pageBusy;refresh()});
  });
  hooks.key.push((e,key,mod)=>{
    if(!state.large||e.target.closest('dialog'))return false;
    if(mod&&key==='f'){e.preventDefault();open();return true}
    if(mod&&key==='g'){
      e.preventDefault();
      if(!panel.isConnected)open();
      run(e.shiftKey);return true;
    }
    if(!panel.isConnected)return false;
    if(key==='escape'){e.preventDefault();batch?cancelBatch():close();return true}
    if(key==='enter'&&e.target===query){e.preventDefault();run(e.shiftKey);return true}
    if(key==='enter'&&e.target===replacement){e.preventDefault();replaceOne();return true}
    return false;
  });
  return {result};
})();
