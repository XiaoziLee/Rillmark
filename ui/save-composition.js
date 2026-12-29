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
