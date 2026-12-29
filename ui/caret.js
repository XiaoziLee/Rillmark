// The hidden textarea wraps literal TeX and Markdown; its line number can
// be hundreds of pixels away from the rendered insertion point. Accept only
// the current projection. IME and selection changes invalidate it.
function projectedCaretBox(field){
  if(field!==active?.field||composing||field.selectionStart!==field.selectionEnd||
      !active.node.classList.contains('local-format'))return;
  const sheet=active.node.querySelector('.inline-sheet');
  if(sheet?.layout?.source===field.value&&sheet.layout.caret===field.selectionStart)
    return sheet.querySelector('.inline-caret')?.getClientRects()[0];
}

// A textarea has no DOM range for its caret. Measure only the current
// paragraph, using the same font and wrap width, after layout has settled.
function caretY(field) {
  const rect = field.getBoundingClientRect();
  if (field.tagName !== 'TEXTAREA') return rect.top + rect.height/2;
  const style = getComputedStyle(field);
  const lineHeight = parseFloat(style.lineHeight);
  const projection=projectedCaretBox(field);
  if(projection)return projection.top+projection.height/2;
  if (active.node.classList.contains('live')) {
    return active.node.getBoundingClientRect().bottom - lineHeight/2;
  }
  const pos = field.selectionDirection === 'backward' ? field.selectionStart : field.selectionEnd;
  if (!pos || rect.height < lineHeight * 1.5) return rect.top + lineHeight/2;
  if (!state.raw && pos === field.value.length && field.value.includes('\n')) return rect.bottom - lineHeight/2 - 2;
  const mirror = document.createElement('div');
  Object.assign(mirror.style,{
    position:'fixed', visibility:'hidden', pointerEvents:'none', top:'0',left:'0',
    width:field.clientWidth + 'px', font:style.font, lineHeight:style.lineHeight,
    letterSpacing:style.letterSpacing, whiteSpace:style.whiteSpace,
    overflowWrap:style.overflowWrap, wordBreak:style.wordBreak, tabSize:style.tabSize,
    padding:style.padding
  });
  const marker = document.createElement('span');
  marker.textContent = '\u200b';
  mirror.append(field.value.slice(0,pos), marker, field.value.slice(pos));
  document.body.append(mirror);
  const cursor = marker.getBoundingClientRect();
  const y = rect.top + cursor.top + cursor.height/2 - field.scrollTop;
  mirror.remove();
  return y;
}

// Preserve the visible line, including if a preceding image gets its natural
// height after the toggle. User input or scrolling immediately takes priority.
const sourceAnchor=(()=>{
  let cancel;
  function capture(field){
    cancel?.();
    if(!field||state.large||state.dense||state.text.length>100000||
       paper.classList.contains('typewriter-mode'))return;
    const r=scrollPane.getBoundingClientRect(),y=caretY(field);
    if(y>r.top&&y<r.bottom)return y;
  }
  function restore(y){
    const field=active?.field;
    if(!field||state.large||state.dense||state.text.length>100000||y==null||
       paper.classList.contains('typewriter-mode'))return;
    function align(){
      if(active?.field!==field||!field.isConnected){cancel?.();return}
      const delta=caretY(field)-y;
      if(Math.abs(delta)>1)scrollPane.scrollTop+=delta;
    }
    align();
    if(state.raw||!paper.querySelector('img'))return;
    const watch=new ResizeObserver(align);
    const events=['wheel','pointerdown','touchstart','keydown','beforeinput','compositionstart'];
    const timeout=setTimeout(stop,4500);
    function stop(){
      clearTimeout(timeout);watch.disconnect();
      for(const key of events)document.removeEventListener(key,stop,true);
      cancel=null;
    }
    cancel=stop;
    for(const key of events)document.addEventListener(key,stop,{capture:true,passive:true});
    watch.observe(paper);
  }
  return {capture,restore};
})();
