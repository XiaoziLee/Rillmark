// A highlighted token or language name can occur repeatedly in a block.
// Measure the DOM offset in the code alone, then map that physical line
// back to Markdown, accounting for indentation removed by CommonMark.
function codePoint(event,block){
  const text=state.text.slice(block.start,block.end);
  const fence=completeFence(text);
  if(!fence)return block.end;
  const fallback=block.start+fence.bodyEnd;
  const code=event.target.closest('pre')?.querySelector('code');
  if(!code)return fallback;
  const {clientX:x,clientY:y}=event;
  const hit=document.caretPositionFromPoint?.(x,y)??document.caretRangeFromPoint?.(x,y);
  const target=hit?.offsetNode??hit?.startContainer;
  if(!target||!code.contains(target))return fallback;
  const range=document.createRange();
  range.setStart(code,0);
  range.setEnd(target,hit.offset??hit.startOffset);
  const visible=code.textContent;
  const point=Math.min(range.toString().length,visible.length-Number(visible.endsWith('\n')));
  let display=0,source=fence.body;
  while(source<=fence.bodyEnd){
    const lineEnd=visible.indexOf('\n',display);
    const rawEnd=text.indexOf('\n',source);
    if(lineEnd<0||rawEnd<0||rawEnd>fence.bodyEnd)return fallback;
    if(point<=lineEnd){
      const shown=visible.slice(display,lineEnd),raw=text.slice(source,rawEnd);
      if(shown.trimStart()!==raw.trimStart())return fallback;
      let offset=source+Math.max(0,point-display+raw.length-shown.length);
      if(/[\uDC00-\uDFFF]/.test(text.charAt(offset)))offset--;
      return block.start+offset;
    }
    display=lineEnd+1;
    source=rawEnd+1;
  }
  return fallback;
}

// A compact pair ("~~~\n~~~") has no editable line. Keep the original
// byte-for-byte on click. Supply the separator only with the first input,
// in the same history entry, before the field synchronizes to the document.
paper.addEventListener('beforeinput',e=>{
  const field=active?.field;
  if(e.target!==field||state.raw||state.readOnly||active.block.kind!=='code'||active.block.literal||
     pageBusy||e.defaultPrevented||!e.inputType?.startsWith('insert'))return;
  if(e.isComposing&&active.compactFence)return;
  delete active.compactFence;
  if(field.selectionStart!==field.selectionEnd||field.value.indexOf('\n')!==field.selectionStart-1)return;
  const fence=completeFence(field.value);
  if(fence&&fence.body===fence.close&&field.selectionStart===fence.body){
    active.compactFence={head:field.value.slice(0,fence.body),tail:field.value.slice(fence.close)};
  }
});
function finishCompactFence(e){
  const field=active?.field,pending=active?.compactFence;
  if(!pending||field!==e.target||e.isComposing)return;
  delete active.compactFence;
  const text=field.value;
  if(!text.startsWith(pending.head)||!text.endsWith(pending.tail))return;
  const at=text.length-pending.tail.length;
  if(at<=pending.head.length||text[at-1]==='\n')return;
  const {selectionStart,selectionEnd,selectionDirection}=field;
  field.setRangeText('\n',at,at);
  field.setSelectionRange(selectionStart,selectionEnd,selectionDirection);
}
paper.addEventListener('input',finishCompactFence,true);
paper.addEventListener('compositionend',finishCompactFence,true);
