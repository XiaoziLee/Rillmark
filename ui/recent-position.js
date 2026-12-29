// The host retains only the latest coordinates for this document generation.
// No source, native path or selected text is sent to the history store.
const closedPositions=(()=>{
  let last,wasLocked=false;
  // A locked document has no editable field. Use the visible paragraph
  // rather than resurrecting the last editable range on the next open.
  function readingPoint(){
    if((state.large||state.dense)&&flow.store){
      const point=flow.cursor();
      const local=flow.store.local(point);
      if(local==null)return;
      if(!valid(local)&&point.offset>0)point.offset--;
      return point;
    }
    if(state.large)return;
    const top=scrollPane.getBoundingClientRect().top;
    // Only mounted blocks can serve as viewport anchors.
    let lo=0,hi=blocks.length;
    while(lo<hi){
      const mid=(lo+hi)>>1;
      if(blocks[mid].node?.getBoundingClientRect().bottom>top)hi=mid;
      else lo=mid+1;
    }
    const offset=blocks[lo]?.start??state.caret;
    return {page:0,offset:valid(offset)?offset:0};
  }
  const valid=offset=>Number.isSafeInteger(offset)&&offset>=0&&offset<=state.text.length&&
    !/[\udc00-\udfff]/.test(state.text.charAt(offset));
  function capture(){
    if(!desktop||!documentId||!diskChanges.bound()||switching||pageBusy||pendingSave||dirty||
       composing)return;
    const field=active?.field,store=state.large&&flow.store;
    const selection=store&&streamSelection.current;
    let start,end,backward;
    if(state.readOnly||wasLocked&&!field){
      start=end=readingPoint();
      if(!start)return;
      backward=false;
    }else if(selection&&selection.store===store&&!selection.preview){
      ({start,end}=selection.span);
      backward=selection.span.direction==='backward';
    }else{
      if(!field||state.large&&!store)return;
      const a=active.start+field.selectionStart,b=active.start+field.selectionEnd;
      if(!valid(a)||!valid(b))return;
      start=store?store.point(a):{page:0,offset:a};
      end=store?store.point(b):{page:0,offset:b};
      backward=field.selectionDirection==='backward';
    }
    const value={start,end,backward,raw:!!state.raw&&!state.readOnly,large:state.large};
    if(state.readOnly)value.readOnly=true;
    const key=documentId+' '+JSON.stringify(value);
    if(last===key)return;
    try{send('rememberSelection',value);last=key;wasLocked=!!state.readOnly}
    catch{/* A location hint must never block opening or saving a document. */}
  }
  function restore(info){
    if(info.positionStale)notify('磁盘文稿已改变，已从开头打开');
    if(!info.position)return;
    const {start,end,backward,raw,large}=info.position;
    const page=info.page??0;
    const focus=backward?start:end;
    if(!start||!end||large!==state.large||page!==focus.page||!valid(focus.offset)||
       streamSpan.compare(start,end)>0)return;
    const cross=start.page!==end.page;
    if(cross){
      if(!large||end.page-start.page>=66)return;
    }else if(!valid(start.offset)||!valid(end.offset))return;
    if(state.readOnly)return ()=>{
      state.caret=focus.offset;
      draw();
      if(state.large||state.dense){
        void flow.jump(focus,focus,false,undefined,{readingTop:true});
      }else{
        const block=blocks.find(b=>b.start<=focus.offset&&focus.offset<=b.end);
        block?.node?.scrollIntoView({block:'start'});
      }
    };
    state.raw=raw===true;
    return ()=>{
      if(cross){
        state.caret=focus.offset;
        draw(focus.offset,focus.offset,{keepRange:true});
        streamSelection.select(backward?end:start,focus);
        return;
      }
      draw(start.offset,end.offset,{keepRange:true,imageSource:true});
      const field=active?.field;
      if(!field)return;
      if(backward)field.setSelectionRange(field.selectionStart,field.selectionEnd,'backward');
      if(state.raw&&!state.large&&state.text.length>100000){
        const rect=field.getBoundingClientRect();
        field.scrollTop+=caretY(field)-rect.top-rect.height*.4;
      }else{
        const rect=scrollPane.getBoundingClientRect();
        sourceAnchor.restore(rect.top+rect.height*.4);
      }
    };
  }
  hooks.start.push(()=>{
    if(!desktop)return;
    resetHooks.push(()=>{last=null;wasLocked=false});
    // Native window close can precede a blur. Keep one deduplicated hint in
    // memory as the user moves the caret, without disk I/O on selection.
    for(const type of ['selectionchange','select','pointerup','keyup'])
      document.addEventListener(type,capture,true);
    window.addEventListener('blur',capture);
    hooks.status.push(()=>{
      if(dirty){last=null;return}
      if(documentId&&diskChanges.bound())queueMicrotask(capture);
    });
  });
  return {capture,restore};
})();
