// WebKit can interpret Backspace on a non-editable target as history.back()
// and Shift+Backspace as history.forward(). Let editor and tree shortcuts
// run first; prevent the browser fallback without disabling text editing.
window.addEventListener('keydown',event=>{
  if(event.defaultPrevented||event.key!=='Backspace'||event.isComposing||event.keyCode===229)return;
  const control=event.target;
  if(control.isContentEditable)return;
  if(control instanceof HTMLTextAreaElement&&!control.readOnly&&!control.disabled)return;
  if(control instanceof HTMLInputElement&&!control.readOnly&&!control.disabled&&
     !['button','checkbox','color','file','hidden','image','radio','range','reset','submit'].includes(control.type))return;
  event.preventDefault();
});
