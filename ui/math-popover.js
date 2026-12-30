// The projection owns the visible glyphs. Nothing measured here is an
// offset into the underlying textarea or a persisted document position.
const macInlineFloat=(()=>{
  if(!desktop||window.__rillMac!==true)return;
  const clamp=(n,a,b)=>Math.max(a,Math.min(n,b));
  function sourceBox(field,atCaret){
    const cell=!!cellField&&field===cellField;
    if(composing||(cell?!macGridHistory.owns(field):field!==active?.field||!active.inlineEquation))return;
    const picture=cell&&watched?.classList.contains('mac-cell-picture');
    const code=active.node.querySelector(picture?'.mac-picture-source':'.mac-inline-tex');
    const sheet=code?.closest(cell?'.mac-cell-sheet':'.inline-sheet');
    if(!sheet||sheet.layout?.source!==field.value)return;
    const caret=cell?code.querySelector('.inline-caret')?.getBoundingClientRect():projectedCaretBox(field);
    if(cell){
      // The source may be wider than its column. Anchor to the part
      // actually visible inside both the cell and the table scrollport.
      const area=sheet.parentNode.getBoundingClientRect();
      const parent=field.closest('.grid-scroll,.table.grid-editor').getBoundingClientRect();
      const end=caret??Array.from(code.querySelector('.mac-text-selection')?.getClientRects()??[]).at(
        field.selectionDirection==='backward'?0:-1);
      const row=Array.from(code.getClientRects()).find(r=>end&&r.top<=(end.top+end.bottom)/2&&
        r.bottom>=(end.top+end.bottom)/2)??code.getBoundingClientRect();
      const r=atCaret&&caret?caret:row;
      const left=Math.max(r.left,area.left,parent.left),right=Math.min(r.right,area.right,parent.right);
      const top=Math.max(r.top,area.top),bottom=Math.min(r.bottom,area.bottom);
      if(left>right||bottom<=top)return;
      const box=code.getBoundingClientRect();
      const clipped=box.left<left-1||box.right>right+1||box.top<area.top-1||box.bottom>area.bottom+1;
      return {left,right,top,bottom,width:right-left,context:clipped?code:null};
    }
    if(atCaret&&caret)return caret;
    const lines=Array.from(code.getClientRects());
    if(!lines.length)return;
    if(lines.length===1)return lines[0];
    // For wrapped TeX stay on the insertion line. A selection can span
    // several lines, so anchor to its visible end, not the paragraph.
    const end=caret??Array.from(code.querySelector('.mac-text-selection')?.getClientRects()??[]).at(-1);
    if(end){
      const y=(end.top+end.bottom)/2;
      const line=lines.find(r=>r.top<=y&&y<=r.bottom);
      if(line)return line;
    }
    return lines.at(-1);
  }
  function place(panel,r,center=true,cap=260){
    const frame=scrollPane.getBoundingClientRect(),box=active.node.getBoundingClientRect();
    const gap=center?10:6;
    const below=frame.bottom-r.bottom-gap-6,above=r.top-frame.top-gap-6;
    const min=Math.min(cap,Math.max(panel.scrollHeight+2,panel.querySelector('.inline-preview')?.scrollHeight??0));
    const up=below<min&&above>below;
    const height=clamp(Math.floor(up?above:below),36,cap);
    panel.style.maxHeight=height+'px';
    const x=(center?r.left+r.width/2:r.left)-box.left;
    const width=panel.offsetWidth;
    const left=clamp(center?x-width/2:x,0,box.width-width);
    panel.style.left=left+'px';
    panel.style.top=((up?r.top-panel.offsetHeight-gap:r.bottom+gap)-box.top)+'px';
    panel.style.setProperty('--tip',clamp(x-left,10,width-10)+'px');
    panel.classList.toggle('mac-tex-above',up);
  }
  // Move only the preview's own scrollport, once per new diagnostic or
  // resize. A scroll on the document must not undo a manual inspection.
  let revealed;
  function revealDraft(){
    const word=watched.querySelector('.mac-tex-unknown');
    if(!word){revealed=null;return}
    const area=word.closest('.inline-preview');
    const w=area.clientWidth,h=area.clientHeight;
    // Hover actions change the inner width even when the popover has
    // not resized. Respect a manual pan through these toolbar changes.
    const width=watched.clientWidth;
    if(!w||!h)return;
    if(revealed?.word===word&&revealed.width===width&&revealed.h===h&&
       (revealed.w===w||Math.abs(area.scrollLeft-revealed.left)>1))return;
    const frame=area.getBoundingClientRect(),r=word.getBoundingClientRect();
    if(r.right>frame.left+w-8||r.left<frame.left+8)
      area.scrollLeft+=r.left-frame.left-Math.max(8,(w-r.width)/2);
    if(r.bottom>frame.top+h-6||r.top<frame.top+6)
      area.scrollTop+=r.top-frame.top-Math.max(6,(h-r.height)/2);
    revealed={word,width,h,w,left:area.scrollLeft};
  }
  let watched,picker,frame,cellField;
  const observer=new ResizeObserver(reposition);
  function stop(){
    observer.disconnect();watched=picker=revealed=cellField=null;
    cancelAnimationFrame(frame);frame=0;
  }
  function reposition(){
    frame=0;
    if(!watched)return;
    if(!watched.isConnected||!active?.node.contains(watched))return stop();
    const r=sourceBox(cellField??active.field);
    if(cellField){
      const pane=scrollPane.getBoundingClientRect();
      const visible=r&&r.bottom>=pane.top&&r.top<=pane.bottom;
      watched.hidden=!visible;
      if(picker)picker.hidden=!visible;
      if(!visible)return;
    }
    watched.classList.toggle('mac-tex-float',!!r);
    if(cellField&&!watched.classList.contains('mac-cell-picture'))macCellSource(watched,cellField,r?.context);
    if(r)place(watched,r);
    else watched.style.removeProperty('max-height');
    if(picker&&!picker.isConnected)menu(null);
    if(picker&&r)placeMenu();
    if(r)revealDraft();
  }
  function placeMenu(){
    const command=picker.classList.contains('math-completions');
    const r=sourceBox(cellField??active.field,command);
    if(!r)return;
    // One live preview, shared with the normal popover. Reserve its height
    // only when the complete expression and two choices fit on one side.
    const math=command&&watched.querySelector('.mac-tex-draft math');
    const frame=scrollPane.getBoundingClientRect();
    const room=Math.max(frame.bottom-r.bottom,r.top-frame.top);
    const dock=!!math&&math.getBoundingClientRect().width+26<=picker.clientWidth&&
      room>=math.parentElement.offsetHeight+120;
    watched.classList.toggle('mac-tex-docked',dock);
    picker.classList.toggle('mac-tex-joined',dock);
    if(!dock)return place(picker,r,!command,command?218:330);
    const height=watched.offsetHeight;
    place(picker,{left:r.left,top:r.top-height,bottom:r.bottom+height},false,218);
    const up=picker.classList.contains('mac-tex-above');
    watched.style.top=picker.offsetTop+(up?picker.offsetHeight:-height)+'px';
    watched.style.left=picker.style.left;
    watched.style.setProperty('--tip',picker.style.getPropertyValue('--tip'));
    watched.classList.toggle('mac-tex-above',up);
  }
  function menu(list){
    if(picker!==list){
      if(picker)observer.unobserve(picker);
      picker=list;
    }
    if(!watched)return;
    if(!list){
      if(watched.classList.contains('mac-tex-docked')){
        watched.classList.remove('mac-tex-docked');
        reposition();
      }
      return;
    }
    list.classList.add('mac-inline-picker');
    observer.observe(list);
    placeMenu();
  }
  function watch(bar,cell=null){
    if(watched!==bar){
      stop();watched=bar;cellField=cell;
      if(!bar)return;
      observer.observe(active.node);observer.observe(bar);
      const preview=bar.querySelector('.inline-preview');
      if(preview)observer.observe(preview);
      if(cell)observer.observe(cell);
    }
    reposition();
  }
  function schedule(){
    if(watched&&!frame)frame=requestAnimationFrame(reposition);
  }
  window.addEventListener('resize',schedule);
  scrollPane.addEventListener('scroll',schedule,{passive:true});
  paper.addEventListener('scroll',event=>{
    if(cellField&&event.target.contains(cellField))schedule();
  },{passive:true,capture:true});
  document.addEventListener('selectionchange',schedule);
  document.fonts?.addEventListener('loadingdone',schedule);
  hooks.start.push(()=>resetHooks.push(stop));
  return {watch,sourceBox,menu,schedule,release(bar){if(bar===watched)stop()}};
})();
