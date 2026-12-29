// Bind the save to this lookup, not to a future selection, document or
// composition. Automatic saves just resume their normal idle timer.
function deferHeadingSave(as,automatic){
  const request=streamSelection.current?.formatting;
  if(!request)return false;
  if(automatic)desktopAutoSave.diskChanged();
  else{
    request.as=!!(request.as||as);
    notify(request.label+(request.as?'后另存为…':'后保存…'));
  }
  return true;
}

// Keep manual and automatic saves free of new prompts. Ask before changing
// any text if even this one action cannot fit in a fresh live-save history.
function confirmFormatHistory(label){
  const box=document.createElement('dialog');
  box.id='heading-history';
  box.setAttribute('aria-labelledby','heading-history-title');
  box.innerHTML='<strong id="heading-history-title"></strong>'+
    '<p>本次改动超出常规跨保存撤销上限（2 MiB 或 32 个区段）。保存前可一次撤销。保存后可能无法撤销本次和更早的操作，自动保存也会生效。</p>'+
    '<div><button type="button" autofocus>取消</button><button type="button"></button></div>';
  box.querySelector('strong').textContent='继续'+label+'？';
  return new Promise(resolve=>{
    const [cancel,accept]=box.querySelectorAll('button');
    accept.textContent='继续'+label;
    cancel.onclick=()=>box.close();
    accept.onclick=()=>box.close('accept');
    box.onkeydown=e=>e.stopPropagation();
    box.onclose=()=>{box.remove();resolve(box.returnValue==='accept')};
    document.body.append(box);box.showModal();
  });
}

function streamHeading(level){
  return streamFormat({op:'streamHeading',value:String(level),action:state.raw?'source':'layout'},'设置标题');
}

// A whole-line change or an inline delimiter can begin on an earlier page.
// Read only the missing edges, leave the sink editable during I/O, and
// publish nothing after a cursor move, save, mode change or newer input.
async function streamFormat(operation,label,saveAs){
  const item=streamSelection.current;
  if(!item||item.preview||composing||switching||state.readOnly||pageBusy||streamInput.hold())return;
  const {data,span,store}=item,raw=state.raw,file=fileInfo,id=documentId;
  const inline=operation.op==='streamFormat',pair=operation.op==='streamPair';
  const sameDocument=()=>flow.store===store&&file===fileInfo&&id===documentId;
  if(!document.querySelector('dialog[open]'))document.getElementById('stream-selection')?.focus({preventScroll:true});
  if(!data)return notify(item.reason||'正在读取选区，请稍后再'+label);
  if(pendingSave)return notify('正在保存，请稍后再'+label);
  if(item.formatting||!data.text){
    if(pair)notify(item.formatting?'请等待排版完成后重试':'请选择非空文字');
    return;
  }
  const valid=()=>streamSelection.current===item&&item.data===data&&item.span===span&&
    sameDocument()&&state.raw===raw&&!switching&&!pageBusy&&!state.readOnly&&!pendingSave&&
    !composing&&!streamInput.pending&&!document.querySelector('dialog[open]');
  const stale='选区或文稿已变化，请重新选择';
  const original={start:{...span.start},end:{...span.end},direction:span.direction,text:data.text};
  function verifySelection(){
    for(const range of [span,data.span,streamSpan.ordered(item.anchor,item.focus)]){
      if(!range||range.direction!==original.direction||streamSpan.compare(range.start,original.start)||
        streamSpan.compare(range.end,original.end))throw Error(stale);
    }
    const records=data.records.map(r=>r.entry);
    if(data.text!==original.text||streamSpan.project(store,pageEdits,span,records).text!==original.text)
      throw Error(stale);
  }
  const rows=data.records.slice();
  const plain=row=>pagePlain(row.before,row.entry.page);
  let inputSize=rows.reduce((n,row)=>n+row.before.length,0);
  const edges=async left=>{
    let boundary=left?plain(rows[0]).slice(0,span.start.offset):plain(rows.at(-1)).slice(span.end.offset);
    // A selected blank line also closes the paragraph. Do not read the
    // following (potentially huge) paragraph just to look for another.
    if(inline)boundary=left?boundary+data.text.slice(0,data.text.length-data.text.trimStart().length):
      data.text.slice(data.text.trimEnd().length)+boundary;
    let complete=data.text.endsWith('\n');
    function needsMore(){
      if(inline)return !/\n[ \t]*\n/.test(boundary);
      if(left)return !boundary.includes('\n');
      if(!complete){
        const eol=boundary.indexOf('\n');
        if(eol<0)return true;
        boundary=boundary.slice(eol+1);
        complete=true;
      }
      // An apparent paragraph can be the title or table header of a
      // delimiter on the next page. Stop once the next line can't be a
      // delimiter, even if it is a multi-megabyte unbroken line.
      return !raw&&/^[ \t|:=\-]*$/.test(boundary);
    }
    for(let i=0;needsMore();i++){
      const page=left?rows[0].entry.page-1:rows.at(-1).entry.page+1;
      if(page<0||page>=store.total)return;
      if(i>=8)throw Error(inline?'无法确认完整段落，请缩小范围后重试':'边缘行超过 8 个额外区段，无法确认完整的行');
      const [entry]=await store.fetch(page,1);
      if(!valid()||entry.page!==page)throw Error(stale);
      const row={entry,before:pageEdits.get(page)?.text??entry.text};
      if((inputSize+=row.before.length)>4*1024*1024)throw Error('边缘内容过长，请缩小范围后重试');
      if(left)rows.unshift(row);else rows.push(row);
      const piece=plain(row);
      boundary=inline?(left?piece+boundary:boundary+piece):piece;
    }
  };
  const request=item.formatting={label,as:saveAs};
  let complete=false,reason=stale;
  try{
    // Typing a pair edits the exact selection, independently of syntax.
    // Avoid yielding between the keystroke and its history transaction.
    if(!pair){
      await edges(true);
      if(!valid())return;
      await edges(false);
    }
    if(!valid())return;
    const first=rows[0].entry.page;
    const needContext=!pair&&(inline||!raw)&&first;
    const meta=needContext?(flow.cachedContext(first)??await flow.readContext(first)):null;
    if(!valid())return;
    if(needContext&&meta?.page!==first)throw Error('无法确认段落类型，请等待读取后重试');
    verifySelection();
    let start=span.start.offset;
    function verify(row){
      const {entry:{page,text},before}=row;
      const prior=pageEdits.get(page);
      if((prior?.text??text)!==before||prior&&prior.original!==text)throw Error(stale);
    }
    const pages=rows.map(row=>{
      verify(row);
      const {entry:{page},before}=row;
      if(page<span.start.page)start+=plain(row).length;
      return {page,text:before};
    });
    const plan=pair?streamPairPlan(pages,span,operation,data.text.length):call({...operation,
      pages,start,end:start+data.text.length,last:pages.at(-1).page===store.total-1,meta});
    if(!plan.pages.length){
      complete=true;
      return notify(inline?'所选文字的格式没有变化':'所选行的标题级别没有变化');
    }
    const changes=plan.pages.map(({page,text:after})=>{
      const {entry,before}=rows[page-first];
      const {offset,next,leftCR,rightLF,text:original}=entry;
      return {page,offset,next,leftCR,rightLF,original,before,after};
    });
    const entries=rows.map(row=>row.entry),next=new Map();
    for(const {page} of pages)if(pageEdits.has(page))next.set(page,pageEdits.get(page));
    restoreEdits(next,changes,'after');
    function point(units,right){
      for(const entry of entries){
        const {page}=entry;
        const length=pagePlain(next.get(page)?.text??entry.text,page).length;
        if(units<length||units===length&&(!right||entry===entries.at(-1)))return {page,offset:units};
        units-=length;
      }
      throw Error(stale);
    }
    const remote=plan.start!==plan.end;
    const from=pair?plan.from:point(plan.start,true),to=pair?plan.to:remote?point(plan.end,false):from;
    const backward=span.direction==='backward';
    const after={start:from,end:to,direction:span.direction,remote};
    const projected=remote?streamSpan.project(store,next,after,entries):null;
    if(pair&&projected?.text!==data.text)throw Error('选区已改变，未插入配对符');
    const focus=backward?from:to;
    const transaction={changes,from:item.focus,to:focus,typing:false,added:plan.end-plan.start,removed:data.text.length,
      selection:{formatted:true,before:{...span,remote:true},after}};
    if(desktop&&fileInfo.liveUndo&&pageHistory.exceedsSave(changes)){
      const accept=await confirmFormatHistory(label);
      if(!valid())return;
      $('#stream-selection')?.focus({preventScroll:true});
      if(!accept){reason='已取消'+label;return}
      verifySelection();
      rows.forEach(verify);
    }
    restoreEdits(pageEdits,changes,'after');
    pageChanged.forEach(fn=>fn(transaction));
    status();
    flow.afterSpan(focus,entries,!remote);
    if(remote)streamSelection.select(backward?to:from,focus,undefined,undefined,projected);
    complete=true;
    if(!pair)notify(inline?'已切换所选文字的格式，可一次撤销':'已设置所选行的标题级别，可一次撤销');
  }catch(error){
    reason=error.message||'未能'+label;
    if(valid()&&request.as==null)notify(reason);
  }finally{
    delete item.formatting;
    if(request.as!=null&&sameDocument()){
      if(complete)saveFile(request.as);
      else notify(reason+' · 未保存');
    }
  }
}
