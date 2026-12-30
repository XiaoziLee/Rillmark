// Native backward deletion in some WebViews removes just an accent. Use
// the same UTF-16 boundaries inside fields and across virtual fragments.
function graphemeAt(text,index){
  if(!Number.isSafeInteger(index)||index<0||index>=text.length)return null;
  if(text.charCodeAt(index)<128&&(index===0||text.charCodeAt(index-1)<128)&&
     (index+1===text.length||text.charCodeAt(index+1)<128)){
    if(text[index]==='\r'&&text[index+1]==='\n')return [index,index+2];
    if(text[index]==='\n'&&text[index-1]==='\r')return [index-1,index+1];
    return [index,index+1];
  }
  // Use the same Rust segmentation as the stream planner. Some macOS
  // WebViews report a start one code unit too early at an emoji's lead
  // surrogate, so Segmenter.containing must never choose a deletion range.
  let from=Math.max(0,index-4096),to=Math.min(text.length,index+4096);
  if(from&&/[\udc00-\udfff]/.test(text.charAt(from)))from--;
  if(/[\udc00-\udfff]/.test(text.charAt(to)))to++;
  const slice=text.slice(from,to);
  const [start,end]=call({op:'graphemeAt',text:slice,start:index-from});
  // An unusually long cluster or flag sequence may cross the local window.
  if(start===0&&from||end===slice.length&&to<text.length||
     from&&/^\p{Regional_Indicator}+$/u.test(slice.slice(0,end)))
    return call({op:'graphemeAt',text,start:index});
  return [from+start,from+end];
}
paper.addEventListener('beforeinput',event=>{
  if(composing||event.isComposing||event.defaultPrevented||!event.cancelable||
      state.readOnly||pageBusy||switching)return;
  const backwards=event.inputType==='deleteContentBackward';
  if(!backwards&&event.inputType!=='deleteContentForward')return;
  const field=event.target;
  if(field!==active?.field&&!field.matches('.grid-editor :is(td,th) :is(input,textarea.mac-grid-lines)'))return;
  const caret=field.selectionStart;
  if(caret!==field.selectionEnd)return;
  if(deferWindowDeletion(field,backwards)){event.preventDefault();return}
  const range=graphemeAt(field.value,backwards?caret-1:caret);
  if(!range||range[1]-range[0]<2)return;
  if(field===active?.field&&macBlocks.clearTitle(event,backwards))return;
  event.preventDefault();
  const remove=()=>{
    field.setRangeText('',range[0],range[1],'start');
    field.dispatchEvent(new InputEvent('input',{inputType:event.inputType,bubbles:true}));
  };
  if(field!==active?.field)return remove();
  const before=active.start+caret,after=active.start+range[0];
  editCommands.record([before,before,'none'],[after,after,'none'],remove);
},true);
