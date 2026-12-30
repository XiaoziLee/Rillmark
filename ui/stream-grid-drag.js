// Only the active table gets handles. A repeated header identifies a
// column, never a new source row. Resolve the real table on confirmation.
function bindStreamGridDrag(table){
  const scroll=table.parentElement;
  let drag,input;
  function available(){
    return input.isConnected&&active?.fragmentCell?.input===input&&
      input===document.activeElement&&!state.readOnly&&!composing&&!switching&&
      !pageBusy&&!flow.reading&&pendingSave===null;
  }
  function cancel(){
    if(!drag)return;
    const {handle,id,target}=drag;
    drag=null;
    target?.classList.remove('grid-drop');
    scroll.classList.remove('grid-dragging');
    if(handle.hasPointerCapture(id))handle.releasePointerCapture(id);
  }
  function move(event){
    if(!drag||event.pointerId!==drag.id)return;
    if(!available()||drag.store!==flow.store||drag.source!==state.text)return cancel();
    const {clientX:x,clientY:y}=event,bounds=scroll.getBoundingClientRect();
    if(x>bounds.left&&x<bounds.right&&y>bounds.top&&y<bounds.bottom){
      if(x>bounds.right-18)scroll.scrollLeft+=12;
      if(x<bounds.left+18)scroll.scrollLeft-=12;
    }
    const hit=document.elementFromPoint(x,y)?.closest('td,th');
    let target;
    if(drag.row){
      const edge=streamGridSelection.hit(hit);
      if(edge&&!edge.heading&&streamGridSelection.same(drag.from,edge))
        target=hit.parentElement.cells[0];
    }else if(hit?.closest('table')===table)target=table.rows[0].cells[hit.cellIndex];
    if(drag.target===target)return;
    drag.target?.classList.remove('grid-drop');
    drag.target=target;
    target?.classList.add('grid-drop');
  }
  function drop(event){
    if(!drag||event.pointerId!==drag.id)return;
    move(event);
    if(!drag)return;
    const {from,target,row}=drag;
    cancel();
    if(!target)return;
    if(row)streamGridRows.swap(input,from,streamGridSelection.hit(target));
    else streamGridColumns.swap(input,from,target.cellIndex);
  }
  function grip(cell,row=false){
    const handle=document.createElement('span');
    handle.className='grid-grip '+(row?'grid-row':'grid-column');
    handle.title=row?'拖动交换数据行':'拖动交换整张表的两列';
    handle.setAttribute('aria-hidden','true');
    handle.onpointerdown=event=>{
      if(event.button||event.defaultPrevented||drag||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
      event.preventDefault();event.stopPropagation();
      if(!available())return;
      const from=row?streamGridSelection.hit(cell):cell.cellIndex;
      if(row&&(!from||from.heading))return;
      handle.setPointerCapture(event.pointerId);
      drag={handle,id:event.pointerId,row,from,store:flow.store,source:state.text};
      scroll.classList.add('grid-dragging');
    };
    handle.onclick=event=>{event.preventDefault();event.stopPropagation()};
    handle.onpointermove=move;
    handle.onpointerup=drop;
    handle.onlostpointercapture=handle.onpointercancel=cancel;
    cell.append(handle);
  }
  if(table.rows[0].cells.length>1)for(const cell of table.rows[0].cells)grip(cell);
  for(let i=1;i<table.rows.length;i++)grip(table.rows[i].cells[0],true);
  // Handles belong to the table. A new cell must own its own input
  // without adding another set of handles to every other row.
  return next=>{
    cancel();
    input=next;
    input.addEventListener('blur',cancel);
    input.addEventListener('compositionstart',cancel);
    input.addEventListener('input',cancel);
    input.addEventListener('keydown',e=>{
      if(!drag)return;
      if(e.key==='Escape'){e.stopImmediatePropagation();e.preventDefault()}
      cancel();
    },true);
  };
}
