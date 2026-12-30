// Some engines remove the original selection when dismissing a candidate.
// Others put its text back but collapse the range. Reconcile the native
// field before paragraph, table or pending-save handlers see its value.
(()=>{
  const selections=new WeakMap();
  document.addEventListener('compositionstart',event=>{
    const f=event.target;
    if(f!==active?.field&&!f.matches?.('#mac-save-input,#paper .grid-editor :is(input,textarea.mac-grid-lines)[data-col]'))return;
    const {selectionStart:a,selectionEnd:b,selectionDirection:direction}=f;
    if(a<b)selections.set(f,{a,b,direction,source:f.value});
    else selections.delete(f);
  },true);
  document.addEventListener('compositionend',event=>{
    const f=event.target,prior=selections.get(f);
    if(!prior)return;
    selections.delete(f);
    if(event.data!==''||!f.isConnected)return;
    const {a,b,direction,source}=prior,value=f.value;
    if(value!==source){
      // An empty event alone cannot distinguish dismissal from a real
      // replacement. Never overwrite a changed prefix, suffix or candidate.
      if(value.length!==source.length-(b-a)||!value.startsWith(source.slice(0,a))||
         !value.endsWith(source.slice(b)))return;
      f.setRangeText(source.slice(a,b),a,a,'end');
    }
    f.setSelectionRange(a,b,direction);
  },true);
})();

// Never submit marked text or a stale pre-composition snapshot. The editor,
// grid and cross-window selection each commit in their own compositionend
// listener. Wait for that dispatch and the final input event to finish.
const deferCompositionSave=(()=>{
  let queued=null;
  resetHooks.push(()=>{queued=null});
  document.addEventListener('compositionend',()=>{
    const request=queued;
    if(!request)return;
    setTimeout(()=>{
      if(request!==queued||composing)return;
      queued=null;
      if(request.documentId===documentId&&request.file===fileInfo)saveFile(request.as);
    },0);
  },true);
  // The usual editor shortcut dispatcher deliberately ignores IME events.
  // Capture only an explicit save chord and leave candidate keys untouched.
  document.addEventListener('keydown',event=>{
    if(!composing||event.defaultPrevented||event.altKey||!(event.ctrlKey||event.metaKey)||
       event.key.toLowerCase()!=='s'&&event.code!=='KeyS'||event.target.closest?.('dialog'))return;
    event.preventDefault();
    saveFile(event.shiftKey);
  },true);
  return (as,automatic)=>{
    if(!composing&&!queued)return false;
    if(!automatic){
      queued??={file:fileInfo,documentId,as:false};
      queued.as||=as;
      notify(queued.as?'结束输入后另存为…':'结束输入后保存…');
    }
    return true;
  };
})();
