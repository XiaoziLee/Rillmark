// A click selects an image label, path, tag or TeX body. The first
// keystroke replaces that selection and the next keys extend the same
// word. Never retain an editor, document or DOM node on the undo stack.
function macInlineTyping(field){
  if(!desktop||window.__rillMac!==true||state.raw)return;
  let run,key;
  const stop=()=>{run=key=null};
  for(const type of ['blur','compositionstart','paste','cut','drop'])field.addEventListener(type,stop);
  // A projected sheet receives the pointer instead of the textarea.
  field.parentNode.addEventListener('pointerdown',stop,true);
  field.addEventListener('keydown',e=>{
    if(e.key==='Shift')return;
    if(e.isComposing||e.keyCode===229||e.metaKey||e.altKey||e.ctrlKey||e.key.length!==1)return stop();
    key=e.key;
  });
  field.addEventListener('keyup',()=>{key=null});
  function selected(r,a,b){
    if(r.tag!=='image'&&r.tag!=='math'&&r.tag!=='note')return false;
    if(r.body===a&&r.tail===b)return true;
    if(!r.image)return false;
    const address=r.image.address;
    return macWholePictureTag(field.value,r,a,b)||
      address&&r.start+address[0]===a&&r.start+address[1]===b;
  }
  return event=>{
    const prior=run,letter=key;
    stop();
    if(!letter||event.inputType!=='insertText'||letter!==event.data||event.isComposing||
        field!==active?.field||field.value.length>8192)return;
    const a=field.selectionStart,b=field.selectionEnd,old=field.value;
    const token=a===b?prior?.at===a&&prior.token:
      active.inlineLayout?.source===old&&active.inlineLayout.runs?.some(r=>selected(r,a,b))&&{};
    if(!token)return;
    return ()=>{
      if(field.selectionStart!==a+1||field.selectionEnd!==a+1||
         field.value!==old.slice(0,a)+letter+old.slice(b))return;
      run={at:a+1,token};
      return token;
    };
  };
}
