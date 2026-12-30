// A native Shift selection cannot extend into another textarea. Project
// the two ends into the same editing field only when the moving end
// actually crosses a fragment. Let the platform handle interior selection.
(()=>{
  let reading;
  // An edge at a disk boundary may lie inside a flag, a combining sequence
  // or a joined emoji. Keep the old focus as the Escape target during I/O.
  async function cross(anchor,focus,left){
    const item=streamSelection.pending(anchor,focus);
    if(!item)return;
    const task=reading={item,moves:[left]};
    const valid=()=>reading===task&&streamSelection.current===item&&item.store===flow.store;
    const {store}=item;
    try{
      const [first,count]=streamWindow.range(focus.page,store.total);
      const records=await streamWindow.fetch(store,first,count);
      if(!valid())return;
      if(switching||pageBusy||state.readOnly)throw Error('文稿状态已变化，请重新选择');
      const parts=records.map(r=>pagePlain(pageEdits.get(r.page)?.text??r.text,r.page));
      const text=parts.join('');
      function point(offset){
        for(let i=0;i<parts.length;i++){
          if(offset<parts[i].length||i===parts.length-1)return {page:first+i,offset};
          offset-=parts[i].length;
        }
      }
      let at=parts.slice(0,focus.page-first).reduce((n,s)=>n+s.length,focus.offset);
      for(const [i,left] of task.moves.entries()){
        const range=graphemeAt(text,left?at-1:at);
        if(!range){
          if(!i)throw Error('未找到相邻字符，请重新选择');
          break;
        }
        if(range[1]-range[0]>4096||incompleteWindowCluster(text,range,first>0,first+count<store.total))
          throw Error('无法确认完整字符，请重新选择');
        if(!i&&!streamSpan.compare(anchor,focus))anchor=point(range[left?1:0]);
        at=range[left?0:1];
      }
      streamSelection.resolved(item,anchor,point(at),records);
    }catch(error){
      if(valid()){
        item.reason=error.message;
        notify(item.reason);
        streamInput.ready(item);
      }
    }finally{if(reading===task)reading=null}
  }
  function show(anchor,focus){
    const start=Math.min(anchor,focus),end=Math.max(anchor,focus);
    if(state.large&&end-start>65536){
      streamSelection.select(flow.store.point(anchor),flow.store.point(focus));
      flow.revealSelection(focus<anchor?focus:focus-1);
      return;
    }
    const direction=focus<anchor?'backward':'forward';
    draw(start,end,{keepRange:true,direction});
    const field=active?.field;
    if(!field||field!==document.activeElement)return;
    field.setSelectionRange(start-active.start,end-active.start,direction);
    const y=caretY(field),view=scrollPane.getBoundingClientRect();
    if(y<view.top||y>view.bottom)scrollPane.scrollTop+=y-view.top-view.height*.44;
  }
  function adjust(item,left){
    if(streamInput.pending||item.preview)return;
    if(reading?.item===item){
      if(reading.moves.length<32)reading.moves.push(left);
      return;
    }
    const {anchor,focus,store}=item;
    const pos=store.local(focus);
    if(pos==null)return cross(anchor,focus,left);
    const head=store.pieces[0].page>0,tail=store.pieces.at(-1).page<store.total-1;
    const edge=macRanges.streamBreak(pos,left);
    if(edge===pos)return;
    const span=edge==null?graphemeAt(state.text,left?pos-1:pos):left?[edge,pos]:[pos,edge];
    if(!span&&!(left?head:tail))return;
    if(!span||incompleteWindowCluster(state.text,span,head,tail))return cross(anchor,focus,left);
    const next=span[left?0:1];
    // Page N's end and page N+1's start name the same source caret.
    // Returning to the anchor must collapse the selection, not create an
    // apparently active clipboard range containing zero characters.
    streamSelection.select(anchor,store.local(anchor)===next?anchor:store.point(next));
    flow.revealSelection(edge==null?span[0]:Math.max(0,edge-(left?1:0)));
  }
  function extend(event,key,mod){
    if((!state.large&&!state.dense)||!event.shiftKey||mod||event.altKey||
        (key!=='arrowleft'&&key!=='arrowright')||pageBusy||switching||state.readOnly)return false;
    if(streamSelection.current&&event.target.id==='stream-selection'){
      event.preventDefault();
      adjust(streamSelection.current,key==='arrowleft');
      return true;
    }
    if(event.target!==active?.field||active.inlineEquation||streamSelection.current)return false;
    const field=active.field,left=key==='arrowleft';
    const first=field.selectionStart,last=field.selectionEnd;
    if((left?first>0:last!==field.value.length)||
        first!==last&&(field.selectionDirection==='backward')!==left||
        field.value!==state.text.slice(active.start,active.end))return false;
    const anchor=active.start+(left?last:first),at=left?active.start:active.end;
    const span=graphemeAt(state.text,left?at-1:at);
    const store=flow.store,{pieces,total}=store;
    const head=pieces[0].page>0,tail=pieces.at(-1).page<total-1;
    if(!span&&!(left?head:tail))return false;
    event.preventDefault();
    if(!span||incompleteWindowCluster(state.text,span,head,tail))
      cross(store.point(anchor),store.point(at),left);
    else show(anchor,span[left?0:1]);
    return true;
  }
  hooks.key.push(extend);
})();
