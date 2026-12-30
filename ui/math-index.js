// Reuse the context scanner's ordered disk batches. A page is finalized only
// when the next page arrives so an equation crossing their seam is counted
// once, at its opening block. Only TeX is retained, never whole source pages.
// Formula tuples are also sent to the renderer. Their disk coordinates stay
// local and expire together with the indexed tuple on a document edit.
const formulaOrigins=new WeakMap();
const mathIndexes=new WeakMap();
// Index and viewport must agree on both the cap and the opening page.
function foldStreamEquations(ranges,text){
  return foldStreamBlocks(ranges,text,{formulasOnly:true});
}
function mathCandidate(text,inline,r){
  if(r?.partial&&(r.kind==='code'||r.kind==='table'||r.kind==='math'&&
      (r.carried||r.start!==r.blockStart||r.end!==r.blockEnd)))return false;
  return /\$\$|\\\[|^ {0,3}(?:~{3,}|\x60{3,})[ \t]*math\b/im.test(text)||inline&&/\$|\\\(/.test(text);
}
function mathIndex(store){
  let index=mathIndexes.get(store);
  if(index?.inline===state.inline)return index;
  index={inline:state.inline,next:0,cursor:null,pending:null,sheets:new Map(),checkpoints:new Map([[0,null]]),
    count:0,units:0};
  mathIndexes.set(store,index);
  return index;
}
function mathPage(index,record,next){
  const {raw,page,meta}=record;
  // Prefix scans often consist entirely of ordinary prose. Every math
  // opener uses at least one of these ASCII characters. Check the next
  // eight normalized units too (at most sixteen raw units with CRLF).
  if(!raw.includes('$')&&!raw.includes('\\')&&!raw.includes('~')&&!raw.includes('\x60')&&
     !/[$\\~\x60]/.test(next.slice(0,16)))return;
  const plain=pagePlain(raw,page);
  const following=pagePlain(next.slice(0,2*streamBlockLimit),page+1);
  if(!mathCandidate(plain+following.slice(0,8),index.inline))return;
  const cut=streamBlockLimit-Number(/[\uDC00-\uDFFF]/.test(following.charAt(streamBlockLimit)));
  const text=plain+following.slice(0,cut);
  const {ranges}=call({op:'streamRanges',text,meta,limit:4096,first:!page,last:!following});
  const parts=foldStreamEquations(ranges,text).filter(r=>r.start<plain.length&&mathCandidate(text.slice(r.start,r.end),index.inline,r));
  if(!parts.length)return;
  const rows=call({op:'mathRuns',inline:index.inline,math:{scan:true,runs:parts.map(r=>text.slice(r.start,r.end))}});
  const entries=[];
  for(const [i,formulas] of rows.entries()){
    for(const [offset,tex,block] of formulas){
      if(parts[i].start+offset>=plain.length)continue;
      // Simple inline expressions have no effect on a later formula.
      if(!block&&!tex.includes('\\'))continue;
      if(++index.count>16384||(index.units+=tex.length)>2097152){
        index.full=true;
        index.sheets.clear();
        return;
      }
      const entry=[tex,block];
      formulaOrigins.set(entry,{page,offset:parts[i].start+offset});
      entries.push(entry);
    }
  }
  if(entries.length)index.sheets.set(page,entries);
}
// Exclusive end of finalized pages. The regular reader keeps one page
// for the next seam, whereas the Mac scan already saw its lookahead.
function mathThrough(index){
  return index.next-Number(!!index.pending);
}
function indexMathPages(store,records,contexts,cursor){
  const index=mathIndex(store);
  if(index.full||!records.length||records[0].page>index.next||records.at(-1).page<index.next)return;
  const scanned=mathThrough(index);
  const sheets=index.sheets.size;
  for(const [i,{page,text}] of records.entries()){
    if(page<index.next)continue;
    if(index.pending)mathPage(index,index.pending,text);
    index.pending={raw:text,page,meta:contexts[i]};
    index.next=page+1;
    if(index.next===store.total){
      mathPage(index,index.pending,'');
      index.pending=null;
    }
    if(index.full)break;
  }
  finishMathBatch(store,index,scanned,sheets,cursor);
}
function finishMathBatch(store,index,scanned,sheets,cursor){
  const head=store.pieces.at(0)?.page,tail=store.pieces.at(-1)?.page;
  index.hint=null;
  index.cursor=cursor;
  if(index.next%16===0){
    index.checkpoints.set(index.next,cursor);
    if(index.checkpoints.size>512){
      const keys=index.checkpoints.keys();keys.next();index.checkpoints.delete(keys.next().value);
    }
  }
  const cache=mathWindow;
  if(cache?.store!==store||!cache.groups)return;
  const through=mathThrough(index);
  const complete=scanned<head&&through>=head;
  const extra=cache.missing&&through>tail+1&&sheets!==index.sheets.size;
  if(complete||extra||index.full)refreshMathWindow(cache);
  else scheduleMathScan(cache,index);
}
function mathSurroundings(store){
  const before=[],after=[];
  if(!store.pieces?.length)return {before,after};
  const head=store.pieces[0].page,tail=store.pieces.at(-1).page;
  const index=mathIndex(store);
  if(index.full&&!index.warned){
    notify('历史公式过多，编号和引用暂限当前窗口');
    index.warned=true;
  }
  for(const [page,rows] of index.sheets){
    if(page<head)before.push(...rows);
    else if(page>tail)after.push(...rows);
  }
  return {before,after};
}
function liveMathWindow(cache){
  return mathWindow===cache&&flow.ownsRanges(cache)&&(state.large||state.dense)&&!state.raw&&
    state.inline===cache.inline&&equationTags===cache.tags&&state.text===cache.text;
}
// A valid command may be defined many pages before the visible text.
// Keep that uncertainty separate from actual TeX syntax diagnostics.
function earlierMacMath(){
  const cache=mathWindow;
  if(!desktop||window.__rillMac!==true||!state.large||!cache||!liveMathWindow(cache))return;
  const index=mathIndexes.get(cache.store);
  if(index&&!index.full&&mathThrough(index)<cache.store.pieces[0]?.page)return cache;
}
function scheduleMathScan(cache,index){
  if(cache.readFailed||!state.large||!liveMathWindow(cache)||index.full||index.next>=cache.store.total)return;
  const {store}=cache,head=store.pieces[0].page;
  if(!cache.missing&&(!head||mathThrough(index)>=head))return;
  clearTimeout(cache.timer);
  // Give the viewport's own prefix scan priority. Only fetch unmet context
  // (e.g. native direct seeks) or a forward reference on the current screen.
  cache.timer=setTimeout(async()=>{
    if(!liveMathWindow(cache)||mathIndexes.get(store)!==index||cache.scanning)return;
    if(composing||pageBusy)return scheduleMathScan(cache,index);
    const start=index.next;
    const stop=cache.missing?store.total:head+1;
    if(start>=stop)return;
    const valid=()=>liveMathWindow(cache)&&mathIndexes.get(store)===index&&index.next===start;
    cache.scanning=true;
    try{
      const request=mathScanRequest(store,index,stop);
      cache.sparse=!!request;
      if(request){
        await nativeMathPages(cache,index,request,valid);
        return;
      }
      const input=await store.fetch(start,Math.min(4,stop-start));
      if(!valid())return;
      const batch=input.map(({page,text,offset,next})=>({page,text:pageEdits.get(page)?.text??text,offset,next}));
      const result=call({op:'scanContext',pages:batch,cursor:index.cursor});
      indexMathPages(store,batch,result.pages,result.cursor);
    }catch(err){
      if(valid()){
        notify('公式上下文读取失败 · '+err.message);
        if(earlierMacMath()===cache){
          cache.readFailed=true;
          refreshMathWindow(cache);
        }
      }
    }finally{
      cache.scanning=false;
    }
  },index.hint?0:cache.scanStarted?(cache.sparse?0:8):70);
  cache.scanStarted=true;
}
function refreshMathWindow(cache){
  if(!liveMathWindow(cache))return;
  if(composing||pageBusy||!getSelection().isCollapsed){
    clearTimeout(cache.timer);
    cache.timer=setTimeout(()=>refreshMathWindow(cache),120);
    return;
  }
  const {runs,store,meta,groups}=cache;
  if(!groups)return;
  const restore=desktop&&window.__rillMac===true?flow.holdField():null;
  cache.groups=null;
  cache.missing=false;
  for(const r of groups.keys()){
    if(!r.node?.isConnected)continue;
    const next=renderMathRun(r,runs,store,meta);
    for(const b of r.items??[]){
      if(b===active?.block)continue;
      const changed=next.find(row=>row.start+r.start===b.start&&row.end+r.start===b.end&&row.kind===b.kind);
      if(changed&&changed.html!==b.html){
        b.html=changed.html;
        renderBlock(b.node,b);
      }
    }
  }
  if(active?.field&&active.node.querySelector('.equation-preview'))updateMathPreview(active.field);
  if(active?.cellEdit)macGridLive?.mathChanged();
  const field=active?.field;
  const prose=desktop&&window.__rillMac===true&&field&&active.inlineCache?.rows.length&&
    field.value.includes('\\')&&canLocateInline(active.block.kind,field.value);
  // The active block is skipped above so it keeps its real textarea.
  // Refresh its neighboring equations even when the caret is in prose.
  // A lone slash temporarily hides its closing delimiter from Markdown.
  // Keep that pending pair until the next input can parse it again.
  if(field&&(prose||active.inlineEquation)&&!active.inlineEquation?.commandStart){
    if(prose){
      activeInlineRanges(field,true);
      active.inlineLayout=null;
      if(!localInline.project(field))localInline.schedule();
    }else active.inlineCache=null;
    if(active.inlineEquation)refreshInlinePreview(field);
  }
  restore?.();
}
function clearMathCache(){
    if(flow.store)mathIndexes.delete(flow.store);
    if(mathWindow){
      clearTimeout(mathWindow.timer);
      clearTimeout(mathWindow.local?.timer);
      mathWindow=null;
    }
    call({op:'mathRuns',math:{runs:[]}});
}
hooks.start.push(()=>{
  pageReset.push(clearMathCache);
  pageChanged.push((change,replay)=>{
    const store=flow.store,index=store&&mathIndexes.get(store);
    if(!index)return;
    if(index.full){mathIndexes.delete(store);return}
    // History passes a null change to avoid recording its own replay.
    // Its transaction still identifies every modified page. A tail undo
    // must not discard earlier macros that were already verified.
    const affected=(change??replay)?.changes;
    const page=affected?.length?affected.reduce((first,c)=>Math.min(first,c.page),Infinity):0;
    // A finalized page may depend on the first characters of the next.
    if(page>index.next||page===index.next&&index.pending)return;
    // Re-read the seam before the first edited page, preserving older
    // checkpoints. Replacing the index also cancels any pending old reads.
    const restart={...index,hint:null,pending:null,next:0,count:0,units:0,full:false,localUntil:0};
    for(const pos of index.checkpoints.keys()){
      if(pos>=page&&pos)index.checkpoints.delete(pos);
      else restart.next=pos;
    }
    restart.cursor=restart.checkpoints.get(restart.next);
    for(const [pos,rows] of index.sheets){
      if(pos>=restart.next)index.sheets.delete(pos);
      else for(const [tex] of rows){restart.count++;restart.units+=tex.length}
    }
    mathIndexes.set(store,restart);
  });
});
