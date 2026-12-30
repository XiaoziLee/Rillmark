// One disposable reading layer for the focused cell. The native field
// remains the only owner of text, selection, marked input and clipboard.
const macGridLive=(()=>{
  if(!desktop||window.__rillMac!==true)return;
  let current,queued=false,drag,lastHit;
  // A local image can acquire its actual width after the last key. The
  // caret belongs to the painted sheet, not the unscaled native input.
  const sizes=new ResizeObserver(entries=>{
    if(!current||drag||composing||switching||pageBusy||state.raw||state.readOnly)return;
    const {input,cache,view}=current;
    if(input!==document.activeElement||!macGridHistory.owns(input)||input.value!==cache.source||
       !entries.some(item=>item.target===view))return;
    position(current,false);
    if(current.bar||current.picture)macInlineFloat.schedule();
  });
  function hideMath(){
    if(!current?.bar)return;
    mathTools.releaseCell(current.bar);
    macInlineFloat.release(current.bar);
    current.bar.remove();
    current.bar=current.math=null;
  }
  function finishMath(){
    const input=document.activeElement,row=current?.math;
    if(!row||current.input!==input||!macGridHistory.owns(input)||input.value!==current.cache.source||
       composing||switching||pageBusy||state.readOnly||state.raw)return;
    input.setSelectionRange(row.end,row.end);
    refresh();
  }
  function showMath(){
    const {input,cache,at,until}=current;
    const row=cache.runs.find(r=>r.tag==='math'&&r.body<=at&&until<=r.tail);
    if(cache.prior)cache.prior.focus=row?.equation;
    if(!row||drag)return hideMath();
    const range={...row,start:row.body,end:row.tail,raw:cache.raw};
    if(current.math===row&&current.bar?.isConnected)macInlineFloat.watch(current.bar,input);
    else current.bar=renderInlinePreview(input,range,finishMath);
    current.math=row;
    mathTools.cell(input,current.bar,range);
  }
  function clear(){
    if(current){
      sizes.disconnect();
      hideMath();
      current.picture?.close();
      current.input.classList.remove('mac-cell-painted');
      current.box.remove();
      current=null;
    }
    drag=lastHit=null;
  }
  function layout(input,raw,draft){
    const source=input.value;
    if(raw.length>8192||!draft&&!/[~*_\x60\[<\\$^=]/.test(raw))return;
    const runs=[],cache={source,runs,aliases:[],raw,inline:state.inline,
      math:current?.cache.math,prior:current?.cache.prior};
    for(const r of macGridFormat.runs(raw,state.inline,cache,input)){
      if(r.glyph==='\n'){
        if(input.localName!=='textarea')return;
        continue;
      }
      if(input.localName==='textarea'){
        if(r.image?.address){
          const start=macGridLines.field(input,r.start);
          r.image.address=r.image.address.map(n=>macGridLines.field(input,r.start+n)-start);
        }
        for(const key of ['start','body','tail','end'])r[key]=macGridLines.field(input,r[key]);
      }
      runs.push(r);
    }
    if(draft||runs.length)return cache;
  }
  function position({box,view,input},revealColumn=true){
    // Keep horizontal motion inside this cell. scrollIntoView would move
    // the entire document each time a delimiter appears.
    const caret=view.querySelector('.inline-caret')??
      (input.selectionDirection==='backward'?view.querySelector('.mac-text-selection'):
        [...view.querySelectorAll('.mac-text-selection')].at(-1));
    if(!caret)return;
    const rect=box.getBoundingClientRect(),edges=caret.getClientRects();
    const edge=edges[input.selectionDirection==='backward'?0:edges.length-1];
    if(!edge)return;
    const backward=input.selectionDirection==='backward';
    const x=backward?edge.left:edge.right,prior=box.scrollLeft;
    if(x<rect.left+8)box.scrollLeft+=x-rect.left-8;
    if(x>rect.right-8)box.scrollLeft+=x-rect.right+8;
    if(edge.top<rect.top+3)box.scrollTop+=edge.top-rect.top-3;
    if(edge.bottom>rect.bottom-3)box.scrollTop+=edge.bottom-rect.bottom+3;
    // Opening the rightmost glyph of a wide equation can replace it
    // with much shorter TeX. Re-enter the visible part of this column
    // only on a new caret or selection, never on a manual scroll.
    if(revealColumn&&caret.closest('.mac-inline-tex,.mac-picture-source')){
      const grid=input.closest('.grid-scroll,.table.grid-editor');
      if(!grid||grid.scrollWidth<=grid.clientWidth)return;
      const frame=grid.getBoundingClientRect(),shift=prior-box.scrollLeft;
      const inset=Math.min(frame.width-12,Math.max(32,edge.width+12));
      if(edge.right+shift<frame.left+6)grid.scrollLeft+=edge.right+shift-frame.left-inset;
      else if(edge.left+shift>frame.right-6)grid.scrollLeft+=edge.left+shift-frame.right+inset;
    }
  }
  function paint(){
    queued=false;
    const input=document.activeElement;
    if(composing||switching||state.raw||state.readOnly||!macGridHistory.owns(input)||
       input.closest('[aria-selected=true]'))return clear();
    const raw=macGridLines.raw(input);
    if(!macGridLines.fresh(input,raw))return clear();
    const at=input.selectionStart,until=input.selectionEnd,draft=macGridFormat.draft(input);
    if(current?.input!==input||current.cache.inline!==state.inline||
       !current.box.isConnected)clear();
    const changed=current?.cache.raw!==raw;
    if(changed)drag=lastHit=null;
    if(drag&&!drag.moved)return;
    if(!changed&&current.at===at&&current.until===until&&current.draft===draft&&current.direction===input.selectionDirection)return;
    const cache=changed?layout(input,raw,draft):current.cache;
    if(!cache||!draft&&!cache.runs.length)return clear();
    const view=localInline.cellView(cache,at,until,draft,drag?.exposure,current?.view);
    if(!view)return clear();
    if(!current){
      const box=document.createElement('div');
      box.className='mac-cell-viewport';box.setAttribute('aria-hidden','true');
      box.style.textAlign=getComputedStyle(input).textAlign;
      input.parentElement.append(box);
      input.classList.add('mac-cell-painted');
      current={input,box,cache};
    }
    const {box}=current;
    if(view!==current.view){
      sizes.disconnect();
      box.replaceChildren(view);
      if(view.querySelector('.inline-typeset-image'))sizes.observe(view);
    }
    Object.assign(current,{view,cache,at,until,draft,direction:input.selectionDirection});
    position(current);
    showMath();
    const picture=!drag&&cache.runs.find(r=>r.image&&
      (r.start<at&&until<r.end||macWholePictureTag(cache.source,r,at,until)));
    if(picture){
      current.picture??=macCellPicture(input);
      current.picture.update(picture);
    }else if(current.picture){
      current.picture.close();current.picture=null;
    }
  }
  function refresh(){
    if(queued)return;
    queued=true;
    queueMicrotask(()=>{
      try{paint()}catch(error){clear();throw error}
    });
  }
  function mathChanged(){
    if(!current?.cache.raw.includes('\\')||drag||current.math?.commandStart)return;
    clear();refresh();
  }
  hooks.start.push(()=>resetHooks.push(clear));
  for(const event of ['focusin','input','keyup','select','compositionend']){
    paper.addEventListener(event,e=>{
      if(macGridHistory.owns(e.target))refresh();
    });
  }
  document.addEventListener('selectionchange',()=>{
    if(current||macGridHistory.owns(document.activeElement))refresh();
  });
  for(const event of ['focusout','compositionstart']){
    paper.addEventListener(event,e=>{if(current?.input===e.target)clear()},true);
  }

  // Hit-test the exact text displayed before the native selection moves.
  // Temporarily make the visual layer available only to the DOM hit test.
  function point(event,pick=false){
    const {box,view,input}=current;
    box.classList.add('mac-cell-hit');
    try{
      const hit=localInline.point(view,event,input);
      if(hit){
        if(pick&&hit.picture)return macPictureRange(input.value,hit.picture);
        if(pick&&hit.node?.classList?.contains('inline-typeset-math')){
          const r=current.cache.runs.find(r=>r.tag==='math'&&r.tail===hit.at);
          if(r?.html&&r.body<r.tail)return [r.body,r.tail];
        }
        return hit.at;
      }
      const r=view.getBoundingClientRect();
      if(event.clientX<=r.left||event.clientY<r.top)return 0;
      if(event.clientX>=r.right||event.clientY>r.bottom)return input.value.length;
    }finally{box.classList.remove('mac-cell-hit')}
  }
  paper.addEventListener('pointerdown',event=>{
    if(!current||current.input!==event.target||event.button||event.altKey||event.metaKey||event.ctrlKey||
       event.defaultPrevented||event.isComposing||composing||pageBusy||switching||state.readOnly)return;
    const {input,cache}=current;
    if(input!==document.activeElement||input.value!==cache.source)return;
    const hit=point(event,!event.shiftKey);
    const rangeOnClick=Array.isArray(hit)?hit:null;
    let at=rangeOnClick?rangeOnClick[1]:hit;
    if(at==null)return;
    event.preventDefault();
    const multiple=lastHit?.input===input&&event.timeStamp-lastHit.time<450&&
      Math.abs(lastHit.x-event.clientX)<4&&Math.abs(lastHit.y-event.clientY)<4;
    const count=multiple?lastHit.count+1:1;
    if(multiple)at=lastHit.at;
    lastHit={input,at,count,x:event.clientX,y:event.clientY,time:event.timeStamp};
    const anchor=event.shiftKey?(input.selectionDirection==='backward'?input.selectionEnd:input.selectionStart):at;
    const range=count>1&&!event.shiftKey?localInline.multiClick(input,count,at,cache):null;
    if(range)input.setSelectionRange(...range);
    else{
      input.setSelectionRange(Math.min(anchor,at),Math.max(anchor,at),at<anchor?'backward':'forward');
      // Expanding an opening delimiter mid-gesture moves the text under
      // the pointer. Keep the initial layout until release.
      drag={input,anchor,rangeOnClick,id:event.pointerId,x:event.clientX,y:event.clientY,
        exposure:[current.at,current.until]};
      if(event.isTrusted&&!input.hasPointerCapture(event.pointerId))input.setPointerCapture(event.pointerId);
    }
    refresh();
  },true);
  paper.addEventListener('pointermove',event=>{
    if(!drag||drag.id!==event.pointerId||drag.input!==current?.input||!event.buttons)return;
    if(Math.abs(event.clientX-drag.x)+Math.abs(event.clientY-drag.y)<3)return;
    const at=point(event);
    if(at==null)return;
    drag.moved=true;
    const {input,anchor}=drag;
    input.setSelectionRange(Math.min(anchor,at),Math.max(anchor,at),at<anchor?'backward':'forward');
    refresh();
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture'])
    paper.addEventListener(type,event=>{
      if(!drag||event.pointerId!==drag.id)return;
      if(type==='pointerup'&&drag.rangeOnClick&&!drag.moved&&drag.input===current?.input&&
         drag.input.value===current.cache.source)drag.input.setSelectionRange(...drag.rangeOnClick);
      drag=null;
      if(current)current.at=undefined;
      refresh();
    },true);
  function selectedMath(input){
    if(current?.input!==input||input.value!==current.cache.source)return;
    return current.cache.runs.find(r=>r.tag==='math'&&r.body===input.selectionStart&&r.tail===input.selectionEnd);
  }
  return {refresh,mathChanged,selectedMath};
})();
