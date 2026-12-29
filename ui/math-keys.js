// Delimiters stay in the native field but never in the indentation edit.
// Formula completion and template slots get first refusal via hooks.key.unshift.
function macMathEdit(event,action){
  const f=event.target;
  if(!desktop||window.__rillMac!==true||state.raw||state.readOnly||switching||pageBusy||
     composing||event.isComposing||event.keyCode===229||event.defaultPrevented||!event.cancelable||
     active?.field!==f||active.inlineEquation||streamSelection.current||
     !active.node.querySelector('.mac-equation'))return false;
  const source=f.value,range=equationBounds(source);
  const {selectionStart:a,selectionEnd:b,selectionDirection:dir}=f;
  if(!range||a<range.start||b>range.end)return false;
  const deleting=action==='backspace';
  if(deleting&&(a!==b||a<range.start+2||source.slice(a-2,a)!=='  '))return false;
  try{
    const text=source.slice(range.start,range.end);
    const edit=call({op:'edit',action:'mac-math',value:action,text,start:a-range.start,end:b-range.start});
    if(deleting&&edit.text===text)return false;
    event.preventDefault();
    const value=source.slice(0,range.start)+edit.text+source.slice(range.end);
    const start=range.start+edit.start,end=range.start+edit.end;
    const base=active.start,direction=start===end?'none':dir;
    if(source!==value){
      editCommands.record([base+a,base+b,dir],[base+start,base+end,direction],()=>replaceActive(value));
      f.value=value;
    }
    f.setSelectionRange(start,end,direction);
    markCaret();styleField();
    if(start===end)showCaret();
  }catch(error){event.preventDefault();notify(error.message)}
  return true;
}
hooks.key.push((event,key,mod)=>{
  if(mod||event.altKey)return false;
  if(key==='enter')return macMathEdit(event,event.shiftKey?'plain':'newline');
  if(key==='backspace'&&!event.shiftKey)return macMathEdit(event,'backspace');
  if(key!=='tab')return false;
  return macMathEdit(event,event.shiftKey?'outdent':'indent');
});
paper.addEventListener('beforeinput',event=>{
  if(event.inputType==='deleteContentBackward')macMathEdit(event,'backspace');
},true);
