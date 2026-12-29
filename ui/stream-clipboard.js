// WKWebView's Copy action is synchronous. Resolve the complete selection
// beforehand, and never let the browser copy only the currently mounted runs.
const streamClipboard=(()=>{
  let timer;
  function prepare(item){
    clearTimeout(timer);
    const valid=()=>item===streamSelection.current&&item.store===flow.store;
    const request={store:item.store,edits:pageEdits,span:item.span,valid,
      onReadFailure:()=>{item.readFailed=true}};
    try{
      const data=streamSpan.mounted(request);
      if(data){item.data=data;documentStats.schedule();return}
    }catch(err){item.reason=err.message;notify(err.message);return}
    timer=setTimeout(async()=>{
      try{
        const data=await streamSpan.read(request);
        if(valid()){item.data=data;documentStats.schedule()}
      }catch(err){
        if(valid()){item.reason=err.message;notify(err.message)}
      }
      if(valid())streamInput.ready(item);
    },15);
  }
  // The selection can begin far outside the mounted DOM. Inspect a single
  // run without moving focus. For a cold start only use already read data.
  function startKind(item){
    if(state.raw)return 'source';
    const {start}=item.span;
    try{
      const block=flow.inspectBlock(item.store.local(start));
      if(block)return block.literal?'source':block.kind;
      const row=item.data?.records[0];
      if(!row||row.entry.page!==start.page)return;
      const first=start.page===0,last=start.page===item.store.total-1;
      const meta=first?null:flow.cachedContext(start.page);
      if(!first&&!meta)return;
      const text=pagePlain(row.before,start.page);
      const {ranges}=call({op:'streamRanges',text,first,last,meta,limit:4096});
      const r=ranges.find(r=>r.start<=start.offset&&start.offset<r.end);
      if(!r)return;
      if(r.partial)return r.kind;
      const at=start.offset-r.start;
      const parts=call({op:'render',text:text.slice(r.start,r.end),inline:false});
      return parts.find(b=>b.start<=at&&at<b.end)?.kind;
    }catch{return}
  }
  function literal(kind){
    return ['source','math','code','metadata','html'].includes(kind);
  }
  function copy(e){
    const item=streamSelection.current;
    if(!item||e.defaultPrevented)return;
    e.preventDefault();e.stopPropagation();
    if(item.store!==flow.store||pageBusy||switching||composing)return;
    if(!item.data)return notify(item.reason||'正在读取选区，请稍后再试');
    const {text}=item.data;
    if(!text)return;
    if(!e.clipboardData)return notify('无法访问剪贴板');
    if(e.type==='copy'){
      const kind=startKind(item);
      if(kind&&kind!=='context-pending'&&!literal(kind)){
        try{if(copyAs.writeSelection(e.clipboardData,text))return true}
        catch{/* Preserve the complete source when conversion fails. */}
      }
    }
    try{
      e.clipboardData.setData('text/plain',text);
      try{e.clipboardData.setData('text/markdown',text)}catch{}
      // A protected transfer can ignore or truncate a write without
      // throwing. Do not delete until the complete plain text is present.
      if(e.type==='cut'&&e.clipboardData.getData('text/plain').replaceAll('\r\n','\n')!==text)
        return notify('剪贴板未收到完整选区，已保留原文');
    }catch{return notify('复制失败，请重试')}
    return true;
  }
  return {prepare,copy,startKind,literal};
})();
