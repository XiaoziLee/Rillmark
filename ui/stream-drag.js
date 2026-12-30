// Preserve native selection inside one field or rendered block. Promote it
// to page coordinates only when the pointer crosses that block or the pane.
const streamDrag=(()=>{
  let drag,frame=0,suppress=false;
  const stop=()=>{
    cancelAnimationFrame(frame);frame=0;
    if(!drag)return;
    if(drag.started)streamSelection.clear();
    paper.classList.remove('stream-picking');
    drag=null;
  };
  function begin(e,anchor){
    stop();
    if(e.pointerType!=='mouse'&&e.pointerType!=='pen')return;
    const field=e.target===active?.field?active.field:null;
    if(!anchor&&(!field||active.inlineEquation))return;
    const block=e.target.closest('.block');
    if(!block)return;
    drag={id:e.pointerId,store:flow.store,block,field,anchor,x:e.clientX,y:e.clientY,
      originX:e.clientX,originY:e.clientY,started:false,pending:block.classList.contains('context-pending')};
  }
  const enabled=()=>drag&&drag.store===flow.store&&!switching&&!pageBusy&&!composing&&state.large;
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  function hit(view){
    const box=paper.getBoundingClientRect();
    const {store}=drag;
    if(drag.y<=view.top&&scrollPane.scrollTop<=0&&!store.pieces[0].page)return store.point(0);
    if(drag.y>=view.bottom&&scrollPane.scrollTop+scrollPane.clientHeight>=scrollPane.scrollHeight-2&&
       store.pieces.at(-1).page===store.total-1)return store.point(state.text.length);
    const x=clamp(drag.x,box.left+1,box.right-1),y=clamp(drag.y,view.top+2,view.bottom-2);
    const target=document.elementFromPoint(x,y);
    if(!target||!paper.contains(target))return;
    const event={target,clientX:x,clientY:y};
    // Before the first preview frame a plain editor still owns its
    // textarea. Pointerdown in it stays native, but a drag ending here
    // must address the glyph under the pointer, not the field's caret.
    if(target===active?.field&&desktop&&window.__rillMac===true&&
       ['paragraph','heading','list','quote'].includes(active.block.kind)){
      const at=macRanges.editingHit(event);
      return at==null?undefined:store.point(at);
    }
    const point=streamSelection.point(event);
    if(point)return point;
    if(target!==paper&&!target.classList.contains('flow-run'))return;
    // The pointer can be between paragraphs. Snap to the closer edge,
    // never to a distant block while the next window is loading.
    let nearest,distance=48;
    for(const b of blocks){
      const r=b.node.getBoundingClientRect();
      const d=Math.min(Math.abs(y-r.top),Math.abs(y-r.bottom));
      if(d>=distance)continue;
      nearest=y<(r.top+r.bottom)/2?b.start:b.end;
      distance=d;
    }
    if(nearest!=null)return flow.store.point(nearest);
  }
  function update(){
    frame=0;
    if(!enabled())return stop();
    const view=scrollPane.getBoundingClientRect(),{anchor}=drag;
    const focus=hit(view);
    if(focus&&(!drag.focus||streamSpan.compare(focus,drag.focus))){
      drag.focus=focus;
      streamSelection.select(anchor,focus,drag.x,drag.y,null,true);
    }
    const delta=drag.y<view.top+28?drag.y-view.top-28:Math.max(0,drag.y-view.bottom+28);
    if(delta){
      scrollPane.scrollTop+=clamp(delta*1.25,-64,64);
      frame=requestAnimationFrame(update);
    }
  }
  function move(e){
    if(!drag||e.pointerId!==drag.id)return;
    if(!enabled()||!(e.buttons&1))return stop();
    drag.x=e.clientX;drag.y=e.clientY;
    if(!drag.started){
      // Read the native caret after mousedown, before mousemove extends
      // it. On Mac a backwards drag can still report direction "none".
      // Once the range is nonempty, its lower offset can be the focus.
      if(drag.field&&drag.field!==active?.field)return stop();
      if(!drag.anchor&&drag.field&&drag.field.selectionStart===drag.field.selectionEnd)
        drag.anchor=flow.cursor();
      if(Math.hypot(drag.x-drag.originX,drag.y-drag.originY)<5)return;
      const view=scrollPane.getBoundingClientRect();
      const inside=drag.y>=view.top&&drag.y<view.bottom;
      if(inside&&drag.block.contains(document.elementFromPoint(drag.x,drag.y)))return;
      if(!drag.anchor)drag.anchor=flow.cursor(drag.field.selectionDirection==='backward');
      localInline.handoff(e);
      drag.started=true;
      paper.classList.add('stream-picking');
      getSelection()?.removeAllRanges();
    }
    e.preventDefault();
    if(!frame)frame=requestAnimationFrame(update);
  }
  function up(e){
    if(!drag||drag.id!==e.pointerId)return;
    if(!enabled())return stop();
    // A late index reply can detach the text between press and release.
    // WebKit then sends no click to the original paragraph. Restore that
    // source point only for a stationary press on this document, never
    // after a cancellation, an edit or a deliberate scroll out of view.
    const {anchor,block,pending,originX,originY}=drag;
    const x=drag.x=e.clientX,y=drag.y=e.clientY;
    const still=Math.hypot(x-originX,y-originY)<5;
    if(!drag.started){
      stop();
      if(!pending||!still||block.isConnected||!anchor||state.readOnly||streamSelection.current||
         !paper.contains(e.target)||!getSelection()?.isCollapsed||document.querySelector('dialog[open]'))return;
      const at=flow.store.local(anchor);
      const b=at!=null&&blocks.find(row=>row.start<=at&&at<=row.end);
      if(!b||!b.node?.isConnected)return;
      const view=scrollPane.getBoundingClientRect(),box=b.node.getBoundingClientRect();
      if(box.bottom<=view.top||box.top>=view.bottom)return;
      consume(e);
      draw(at,at,{still:true});
      return;
    }
    // The last pointermove may have been coalesced. Never commit a
    // stale multi-paragraph preview when the pointer returned to its start.
    const view=scrollPane.getBoundingClientRect();
    // An unresolved in-paper release (for example a stale MathML node)
    // cannot authorize deletion all the way to an earlier preview.
    const inside=desktop&&window.__rillMac===true&&y>=view.top&&y<=view.bottom;
    const focus=hit(view)??(still?anchor:inside?null:drag.focus);
    stop();
    consume(e);
    if(!focus)return;
    streamSelection.select(anchor,focus,x,y);
  }
  function consume(e){
    e.preventDefault();
    suppress=true;
    setTimeout(()=>{suppress=false},0);
  }
  hooks.start.push(()=>{
    document.addEventListener('pointermove',move,true);
    document.addEventListener('pointerup',up,true);
    document.addEventListener('pointercancel',e=>{
      if(drag?.id===e.pointerId)stop();
    },true);
    scrollPane.addEventListener('scroll',()=>{
      if(drag?.started&&!frame)frame=requestAnimationFrame(update);
    },{passive:true});
    document.addEventListener('keydown',e=>{
      if(drag?.started&&e.key==='Escape'){e.preventDefault();stop()}
    },true);
    paper.addEventListener('click',e=>{
      if(suppress){suppress=false;e.preventDefault();e.stopPropagation()}
    },true);
    window.addEventListener('blur',stop);
    pageReset.push(stop);
    pageChanged.push(stop);
  });
  return {begin};
})();
