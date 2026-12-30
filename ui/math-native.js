// The Mac worker walks ordinary prose without copying each page through
// the WebView. Only the viewport's own Markdown and TeX parsers decide if
// a candidate counts. There is one lookahead page at a non-final boundary.
function mathScanRequest(store,index,stop){
  const first=index.next;
  if(!desktop||window.__rillMac!==true||fileInfo.mathIndex!==true||
     first<(index.localUntil??0))return;
  const head=store.pieces[0]?.page;
  if(!first&&index.hint&&index.hint.cursor.nextPage===head&&head<stop)
    return {first,count:head+1,prefix:index.hint};
  // Up to 112 finalized pages. Align sparse returns on the existing
  // 16-page checkpoints, including after a short, dense batch.
  const count=Math.min(113-first%16,stop-first);
  if(count<2&&first+1<store.total)return;
  const patches=scanPatches(first,count);
  if(!patches)return;
  return {first,count,patches};
}

async function nativeMathPages(cache,index,request,valid){
  const {store}=cache,{first,count,patches}=request;
  const reply=request.prefix??await nativeWindow(first,count,'readMath',{patches,cursor:index.cursor});
  if(!valid())return;
  const {cursor,candidates}=reply,next=cursor?.nextPage;
  const end=first+count;
  if(!Number.isSafeInteger(next)||next<=first||next>end-Number(end<store.total)||
     !cursor.state||!Array.isArray(candidates)||candidates.length>(request.prefix?8:4)||
     candidates.some((r,i)=>!Number.isSafeInteger(r.page)||r.page<first||r.page>=next||
       (i>0&&candidates[i-1].page>=r.page)))throw Error('无效的公式索引');
  const pages=new Map();
  const load=async(start,limit)=>{
    const records=await store.fetch(start,limit-start);
    for(const r of records)pages.set(r.page,r);
  };
  // A prior WebKit batch may have left exactly one unfinalized page.
  // Gather all required text before modifying the index, so a cancelled
  // or failed read never leaves a half-counted prefix.
  const wanted=candidates.map(r=>r.page);
  if(index.pending)wanted.unshift(first-1);
  for(let i=0;i<wanted.length;){
    const start=Math.max(first,wanted[i]);
    let limit=wanted[i++]+2;
    while(i<wanted.length&&wanted[i]<=limit)limit=wanted[i++]+2;
    await load(start,Math.min(limit,store.total));
    if(!valid())return;
  }
  if(request.prefix&&index.hint!==request.prefix)return;
  const text=page=>pageEdits.get(page)?.text??pages.get(page)?.text??'';
  const from=mathThrough(index),sheets=index.sheets.size;
  if(index.pending)mathPage(index,index.pending,text(first));
  for(const row of candidates){
    if(index.full)break;
    const {page}=row,{offset,next}=pages.get(page);
    const meta={...row,offset,next};
    mathPage(index,{page,raw:text(page),meta},text(page+1));
  }
  index.pending=null;
  index.next=next;
  // In a dense section virtually every page needs parsing anyway.
  // Avoid a second disk pass for the next few WebKit batches.
  if(candidates.length===4&&next-first<=8)index.localUntil=next+32;
  finishMathBatch(store,index,from,sheets,cursor);
}
