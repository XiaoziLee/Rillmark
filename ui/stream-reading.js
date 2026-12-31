// The old page start can be in the middle of a different UTF-8 page
// after saving. A position supplied by Rust also incorporates edits made
// after the snapshot. Otherwise use the byte shift before the old page.
// Verify a short source sample before moving a single pixel.
const streamReading=(()=>{
  const encoder=new TextEncoder();
  function bookmark(store,view,snapshot){
    const {page,offset}=store.point(view.pos);
    const {entry}=store.pieces.find(p=>p.page===page);
    let byte=entry.offset;
    for(const edit of snapshot.values()){
      if(edit.page<page)byte+=encoder.encode(edit.text).length-(edit.next-edit.offset);
    }
    return {page,offset,byte,dy:view.dy,glyph:view.glyph,sample:store.text.slice(view.pos,view.pos+64)};
  }
  function target(mark,positions,total){
    const mapped=positions.find(p=>p.from===mark.page);
    const page=mark.edge?(mark.edge==='last'?total-1:0):
      mapped?.page??Math.max(0,Math.min(total-1,Math.floor(mark.byte/PAGE)));
    function locate(records,edits){
      const body=records.map(p=>pagePlain(edits.get(p.page)?.text??p.text,p.page));
      if(mark.edge)return {pos:mark.edge==='last'?body.join('').length:0,dy:0};
      const i=records.findIndex(p=>mapped?p.page===mapped.page:p.offset<=mark.byte&&p.next>mark.byte);
      if(i<0)return;
      const entry=records[i];
      let origin=mapped?.offset;
      if(origin==null){
        const bytes=encoder.encode(entry.text).subarray(0,mark.byte-entry.offset);
        const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
        try{origin=pagePlain(decoder.decode(bytes),entry.page).length}
        catch{return}
      }
      const pos=body.slice(0,i).join('').length+origin+mark.offset;
      const text=body.join('');
      if(pos>text.length||!text.startsWith(mark.sample,pos))return;
      return {pos,dy:mark.dy,glyph:mark.glyph};
    }
    return {page,locate};
  }
  // Retain geometry only, never Markdown or DOM nodes. An absolute
  // scroll offset and the same thumb fraction need not coincide when
  // the last window is shorter than the full pages in the middle.
  function delta(mark,view){
    if(!mark?.span||mark.width!==view.width||mark.height!==view.height||
       view.top<=0||view.top>=view.span-1)return;
    const direct=view.top-mark.top,scaled=view.top-Math.round(mark.top*view.span/mark.span);
    const d=Math.abs(direct)<Math.abs(scaled)?direct:scaled;
    if(Math.abs(d)<view.height)return d;
  }
  // During an adjacent read the wheel can cross into the compressed
  // scrollbar. Carry the pixel delta from the previous measured row only
  // if actual wheel events account for it. A thumb seek must still win.
  // An offscreen editor may still own the insertion point. A change
  // of editor invalidates this trip, even in identical source text.
  function continuedWheel(mark,view,wheel,owner){
    if(mark.owner!==owner||mark.raw!==view.raw||mark.width!==view.width||mark.height!==view.height||
       view.top<=0||view.top>=view.span-1)return;
    const distance=view.top-mark.top+mark.held;
    if(wheel*distance<=0||Math.abs(wheel-distance)>Math.max(view.height,Math.abs(wheel)*.08))return;
    return {pos:mark.pos,dy:mark.dy-distance,glyph:mark.glyph};
  }
  function visits(){
    const recent=[];
    function remember(mark){
      if(!mark||mark.top<=0||mark.top>=mark.span-1)return;
      const i=recent.findIndex(v=>v.first===mark.first&&v.pos===mark.pos);
      if(i>=0)recent.splice(i,1);
      recent.unshift(mark);
      if(recent.length>8)recent.pop();
    }
    function find(view){
      let closest;
      for(const mark of recent){
        const d=delta(mark,view);
        if(d==null||mark.raw!==view.raw||closest&&Math.abs(closest.delta)<=Math.abs(d))continue;
        closest={mark,delta:d};
      }
      return closest;
    }
    return {remember,find,clear(){recent.length=0}};
  }
  return {bookmark,target,delta,continuedWheel,visits};
})();
