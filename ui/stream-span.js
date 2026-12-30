// A selection lives in the original file's page coordinates, even after a
// window is unmounted. Offsets refer to edited, LF-normalized UTF-16 text.
const streamSpan=(()=>{
  const compare=(a,b)=>a.page-b.page||a.offset-b.offset;
  const limit=2*1024*1024,encoder=new TextEncoder();
  // Only selections assembled by collect() have verified byte counts.
  const sizes=new WeakMap();
  const tooLong=()=>Error('选区过长，请缩小到 2 MiB 和 66 个区段以内');
  const invalid=()=>Error('选区或原文已变化，请重新选择');
  function ordered(anchor,focus){
    return compare(anchor,focus)<=0
      ?{start:anchor,end:focus,direction:'forward'}
      :{start:focus,end:anchor,direction:'backward'};
  }
  function check(text,offset){
    if(!Number.isSafeInteger(offset)||offset<0||offset>text.length||
       /[\uDC00-\uDFFF]/.test(text.charAt(offset)))throw invalid();
  }
  // Visible and remote selections share all source, size and UTF-16 checks.
  function collect({store,edits,span}){
    const {start:a,end:b}=span;
    if(compare(a,b)>0||a.page<0||b.page>=store.total)throw invalid();
    if(b.page-a.page>=66)throw tooLong();
    const records=[],parts=[];
    let bytes=0,rawBytes=0;
    function add(batch){
      for(const entry of batch){
        const {page,text:original}=entry,edit=edits.get(page);
        if(page!==a.page+records.length||edit&&edit.original!==original)throw invalid();
        const before=edit?.text??original;
        if(before.length>limit||(rawBytes+=encoder.encode(before).length)>3*limit)throw tooLong();
        const plain=pagePlain(before,page);
        const start=page===a.page?a.offset:0,end=page===b.page?b.offset:plain.length;
        check(plain,start);check(plain,end);
        const selected=plain.slice(start,end);
        if((bytes+=encoder.encode(selected).length)>limit)throw tooLong();
        parts.push(selected);
        records.push({entry,before});
      }
    }
    function finish(){
      if(records.length!==b.page-a.page+1)throw invalid();
      const data={span,records,text:parts.join('')};
      sizes.set(data,{store,bytes});
      return data;
    }
    return {add,finish};
  }
  function current(item,edits){
    const {data,span}=item;
    if(!data||compare(span.start,data.span.start)||compare(span.end,data.span.end)||
       span.direction!==data.span.direction)return false;
    return data.records.every(({entry,before})=>{
      const edit=edits.get(entry.page);
      return (edit?.text??entry.text)===before&&(!edit||edit.original===entry.text);
    });
  }
  // Reuse a verified selection as the moving end advances. A single key
  // must not read or encode all the intervening pages again. A changed
  // edit, a rebound file or an unknown endpoint goes through prepare().
  function resize(item,edits,span){
    const {store,data,focus}=item,size=sizes.get(data);
    if(size?.store!==store||span.direction!==item.span.direction||!current(item,edits))return;
    const {records,text}=data;
    const back=span.direction==='backward',next=back?span.start:span.end;
    if(compare(item.anchor,back?span.end:span.start))return;
    if(next.page!==focus.page){
      // A seam can add or drop a page. Revalidate both page and byte
      // limits using the union of the selection and the resident window.
      const known=new Map(records.map(({entry})=>[entry.page,entry]));
      for(const {entry} of store.pieces){
        const old=known.get(entry.page);
        if(old&&(old.text!==entry.text||old.offset!==entry.offset||old.next!==entry.next))return;
        known.set(entry.page,entry);
      }
      const entries=[];
      for(let i=span.start.page;i<=span.end.page;i++){
        if(!known.has(i))return;
        entries.push(known.get(i));
      }
      return project(store,edits,span,entries);
    }
    const piece=store.pieces.find(p=>p.page===focus.page);
    const row=records.at(back?0:-1);
    if(!piece||row.entry.page!==piece.page||piece.raw!==row.before||piece.entry.text!==row.entry.text)return;
    const a=focus.offset,b=next.offset;
    check(piece.plain,a);check(piece.plain,b);
    const part=piece.plain.slice(Math.min(a,b),Math.max(a,b)),grow=back?b<a:b>a;
    const bytes=size.bytes+(grow?1:-1)*encoder.encode(part).length;
    if(bytes>limit)throw tooLong();
    const value=grow?(back?part+text:text+part):(back?text.slice(part.length):text.slice(0,text.length-part.length));
    const result={span,records,text:value};
    sizes.set(result,{store,bytes});
    return result;
  }
  // Most cross-field selections never leave the existing 3-page window.
  // Make them actionable in this event turn, before the next native key,
  // cut or composition event. Leave unusually large edited pages to read().
  function mounted(request){
    const {pieces}=request.store,{start,end}=request.span;
    const first=start.page-pieces[0].page,last=end.page-pieces[0].page;
    if(first<0||last>=pieces.length||last-first>2)return;
    const group=pieces.slice(first,last+1);
    if(group.some(p=>p.raw.length>128*1024))return;
    const result=collect(request);
    result.add(group.map(p=>p.entry));
    return result.finish();
  }
  // Never bind fetched pages into the viewport. Cancelling a generation
  // drops the temporary buffer without changing the document or history.
  async function read(request){
    const {store,span:{start:a,end:b},valid}=request;
    const result=collect(request);
    for(let first=a.page;first<=b.page;first+=4){
      if(!valid())throw invalid();
      let batch;
      try{batch=await store.fetch(first,Math.min(4,b.page-first+1))}
      catch(error){if(valid())request.onReadFailure?.();throw error}
      if(!valid())throw invalid();
      result.add(batch);
      if(first+4<=b.page)await new Promise(resolve=>setTimeout(resolve,0));
    }
    if(!valid())throw invalid();
    return result.finish();
  }
  // The live-save response maps the start's old page to a new page. The
  // endpoint can now be dozens of unrelated pages away. Walk only the saved
  // selection, verify all of it, and never expose a truncated selection.
  async function remap({store,edits,page,offset,text,direction,valid}){
    let start,used=0;
    const records=[];
    const stop=Math.min(store.total,page+96);
    for(let first=page;first<stop;){
      if(!valid())throw invalid();
      const count=first===page?1:Math.min(4,stop-first,Math.ceil((text.length-used)/PAGE));
      const batch=await store.fetch(first,count);
      if(!valid())throw invalid();
      if(!batch.length)throw invalid();
      first+=batch.length;
      for(const entry of batch){
        const edit=edits.get(entry.page);
        if(edit&&edit.original!==entry.text)throw invalid();
        const before=edit?.text??entry.text,plain=pagePlain(before,entry.page);
        if(offset>=plain.length&&used===0){offset-=plain.length;continue}
        check(plain,offset);
        start??={page:entry.page,offset};
        const n=Math.min(text.length-used,plain.length-offset);
        if(text.slice(used,used+n)!==plain.slice(offset,offset+n))throw invalid();
        used+=n;
        records.push({entry,before});
        if(records.length>66)throw tooLong();
        if(used===text.length){
          const end={page:entry.page,offset:offset+n};
          check(plain,end.offset);
          return {records,text,span:{start,end,direction,remote:true}};
        }
        offset=0;
      }
    }
    throw invalid();
  }
  // Before committing a distributed edit, validate the resulting range
  // under the same byte and scalar limits as a fresh clipboard read.
  function project(store,edits,span,entries){
    const result=collect({store,edits,span});
    result.add(entries.filter(e=>e.page>=span.start.page&&e.page<=span.end.page));
    return result.finish();
  }
  return {compare,ordered,current,resize,mounted,read,remap,project};
})();
