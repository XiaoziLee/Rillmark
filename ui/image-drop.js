// A file drop has its own insertion point. A selection that happened to
// remain in the focused field (possibly off-screen) must never be replaced.
function fieldDropOffset(field,event){
  const {clientX:x,clientY:y}=event;
  const sheet=active.node.querySelector('.inline-sheet');
  if(active.node.classList.contains('local-format')){
    if(sheet?.layout?.source!==field.value)return;
    return localInline.point(sheet,event)?.at;
  }
  if(field.tagName!=='TEXTAREA'||field.value.length>131072)return;
  const rect=field.getBoundingClientRect();
  if(x<rect.left||x>=rect.right||y<rect.top||y>=rect.bottom)return;
  const direct=document.caretPositionFromPoint?.(x,y);
  if(direct?.offsetNode===field)return direct.offset;
  // WebKit and Chromium may return the element outside the control.
  // Match its wrapping and scroll in a temporary transparent text node.
  const style=getComputedStyle(field);
  const mirror=document.createElement('div');
  mirror.setAttribute('aria-hidden','true');
  Object.assign(mirror.style,{position:'fixed',opacity:'0',zIndex:'2147483647',
    top:rect.top+field.clientTop+'px',left:rect.left+field.clientLeft+'px',
    width:field.clientWidth+'px',height:field.clientHeight+'px',overflow:'hidden',
    boxSizing:'border-box',padding:style.padding,font:style.font,fontKerning:style.fontKerning,
    textAlign:style.textAlign,textIndent:style.textIndent,lineHeight:style.lineHeight,
    letterSpacing:style.letterSpacing,wordSpacing:style.wordSpacing,direction:style.direction,
    whiteSpace:style.whiteSpace,wordBreak:style.wordBreak,overflowWrap:style.overflowWrap,
    tabSize:style.tabSize});
  const text=document.createTextNode(field.value+'\u200b');
  mirror.append(text);document.body.append(mirror);
  try{
    mirror.scrollTop=field.scrollTop;mirror.scrollLeft=field.scrollLeft;
    const hit=document.caretPositionFromPoint?.(x,y)??document.caretRangeFromPoint?.(x,y);
    if((hit?.offsetNode??hit?.startContainer)===text)
      return Math.min(field.value.length,hit.offset??hit.startOffset);
  }finally{mirror.remove()}
}

function placeImageDrop(event){
  const field=active?.field;
  if(field&&active.node?.contains(event.target)){
    const at=fieldDropOffset(field,event);
    if(!Number.isInteger(at)||at<0||at>field.value.length)return false;
    const pos=graphemeAt(field.value,at)?.[0]??at;
    field.setSelectionRange(pos,pos);
    markCaret();
    return true;
  }
  const block=blocks.find(b=>b.node?.contains(event.target));
  if(!block){
    if(state.text.length)return false;
    draw(0);
    return !!active?.field;
  }
  const rect=block.node.getBoundingClientRect();
  const within=event.clientX>=rect.left&&event.clientX<rect.right&&
    event.clientY>=rect.top&&event.clientY<rect.bottom;
  const hit=!within?block.end:block.literal?streamLiteral.point(event,block):pointerOffset(event,block);
  if(!Number.isInteger(hit)||hit<block.start||hit>block.end)return false;
  const at=graphemeAt(state.text,hit)?.[0]??hit;
  if(at<block.start)return false;
  draw(at,at,{still:true,left:at===block.end});
  return !!active&&(!active.field||active.field.selectionStart===active.field.selectionEnd);
}
