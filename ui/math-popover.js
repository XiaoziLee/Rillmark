// The projection owns the visible glyphs. Nothing measured here is an
// offset into the underlying textarea or a persisted document position.
const macInlineFloat=(()=>{
  if(!desktop||window.__rillMac!==true)return;
  const clamp=(n,a,b)=>Math.max(a,Math.min(n,b));
  function sourceBox(field,atCaret){
    if(field!==active?.field||!active.inlineEquation||composing)return;
    const code=active.node.querySelector('.mac-inline-tex');
    const sheet=code?.closest('.inline-sheet');
    if(!sheet||sheet.layout?.source!==field.value)return;
    const caret=projectedCaretBox(field);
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
  let watched,picker,frame;
  const observer=new ResizeObserver(reposition);
  function stop(){
    observer.disconnect();watched=picker=null;
    cancelAnimationFrame(frame);frame=0;
  }
  function reposition(){
    frame=0;
    if(!watched)return;
    if(!watched.isConnected||!active?.node.contains(watched))return stop();
    const r=sourceBox(active.field);
    watched.classList.toggle('mac-tex-float',!!r);
    if(r)place(watched,r);
    else watched.style.removeProperty('max-height');
    if(picker&&!picker.isConnected)menu(null);
    if(picker&&r)placeMenu();
  }
  function placeMenu(){
    const command=picker.classList.contains('math-completions');
    const r=sourceBox(active.field,command);
    if(r)place(picker,r,!command,command?218:330);
  }
  function menu(list){
    if(picker!==list){
      if(picker)observer.unobserve(picker);
      picker=list;
    }
    if(!list||!watched)return;
    list.classList.add('mac-inline-picker');
    observer.observe(list);
    placeMenu();
  }
  function watch(bar){
    if(watched!==bar){
      stop();watched=bar;
      if(!bar)return;
      observer.observe(active.node);observer.observe(bar);
    }
    reposition();
  }
  function schedule(){
    if(watched&&!frame)frame=requestAnimationFrame(reposition);
  }
  window.addEventListener('resize',schedule);
  scrollPane.addEventListener('scroll',schedule,{passive:true});
  document.addEventListener('selectionchange',schedule);
  document.fonts?.addEventListener('loadingdone',schedule);
  hooks.start.push(()=>resetHooks.push(stop));
  return {watch,sourceBox,menu};
})();
