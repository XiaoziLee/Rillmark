// A long expression may extend past both sides of the cell. Keep the
// row height fixed and show its complete TeX in the existing preview.
// The focused field still owns input, history, composition and selection.
function macCellSource(bar,input,code){
  const prior=bar.querySelector('.mac-cell-tex-source');
  if(prior&&prior.origin===code)return;
  prior?.remove();
  if(!code)return;
  const cache=code.closest('.mac-cell-sheet')?.layout;
  const a=input.selectionStart,b=input.selectionEnd;
  const row=cache?.runs.find(r=>r.tag==='math'&&r.body<=a&&b<=r.tail);
  if(!row||cache.source!==input.value||row.body===row.tail)return;
  const text=cache.source.slice(row.body,row.tail);
  if(code.textContent!==text)return;
  const panel=document.createElement('div'),mark=document.createElement('span');
  panel.className='mac-cell-tex-source';
  panel.setAttribute('aria-hidden','true');
  panel.origin=code;
  function paint(x,y){
    const left=Math.min(x,y),right=Math.max(x,y);
    mark.textContent=cache.source.slice(left,right);
    panel.replaceChildren(cache.source.slice(row.body,left),mark,cache.source.slice(right,row.tail));
  }
  paint(a,b);
  // The preview has no editable copy. Resolve each hit against this
  // occurrence of the expression in the decoded, native text field.
  function hit(e){
    const point=document.caretPositionFromPoint?.(e.clientX,e.clientY)??
      document.caretRangeFromPoint?.(e.clientX,e.clientY);
    const node=point?.offsetNode??point?.startContainer;
    if(!node||!panel.contains(node))return;
    const range=new Range();
    range.selectNodeContents(panel);
    range.setEnd(node,point.offset??point.startOffset);
    const at=range.toString().length;
    if(!at||at===text.length)return row.body+at;
    return row.body+graphemeAt(text,at)[0];
  }
  function valid(){
    return panel.isConnected&&code.isConnected&&input===document.activeElement&&
      macGridHistory.owns(input)&&cache.source===input.value&&a===input.selectionStart&&b===input.selectionEnd&&
      !composing&&!switching&&!pageBusy&&!state.readOnly&&!state.raw;
  }
  let drag;
  panel.onpointerdown=e=>{
    if(e.button!==0||e.metaKey||e.ctrlKey||e.altKey||!valid())return;
    e.preventDefault();e.stopPropagation();
    const end=hit(e);
    if(end==null)return;
    const start=e.shiftKey?(input.selectionDirection==='backward'?b:a):end;
    drag={id:e.pointerId,start,end};
    if(e.isTrusted)panel.setPointerCapture(e.pointerId);
    paint(start,end);
  };
  panel.onpointermove=e=>{
    if(!drag||drag.id!==e.pointerId||!e.buttons||!valid())return;
    const end=hit(e);
    if(end==null||end===drag.end)return;
    drag.end=end;
    paint(drag.start,end);
  };
  panel.onpointerup=panel.onpointercancel=panel.onlostpointercapture=e=>{
    if(!drag||drag.id!==e.pointerId)return;
    const {start,end}=drag;
    drag=null;
    if(e.type!=='pointerup'||!valid())return paint(a,b);
    input.setSelectionRange(Math.min(start,end),Math.max(start,end),end<start?'backward':'forward');
    macGridLive.refresh();
  };
  bar.prepend(panel);
  if(panel.scrollHeight<=panel.clientHeight)return;
  const rect=panel.getBoundingClientRect();
  const end=Array.from(mark.getClientRects()).at(input.selectionDirection==='backward'?0:-1);
  if(end&&end.bottom>rect.bottom-4)panel.scrollTop+=end.bottom-rect.bottom+6;
}
