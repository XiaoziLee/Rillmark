// Native closes can arrive while the IPC queue still contains the first
// "dirty" notification. Freeze the exact generation before confirming it.
const windowClosing=(()=>{
  let hold;
  function prepare(token,id){
    if(!desktop||hold||documentId!==id)return 0;
    // Failed input may exist only in a recovery dialog on a clean file.
    if(streamInput.recovering){notify('请先复制未应用的输入并关闭恢复窗口');return 0}
    if(composing||streamInput.pending||switching||pageBusy||pendingSave||document.body.inert){
      notify('请先结束输入、切换或保存，再关闭窗口');
      return 0;
    }
    closedPositions.capture();
    flushDraft();
    hold={token,focus:document.activeElement};
    switching=true;
    document.body.inert=true;
    return dirty?2:1;
  }
  function resume(token){
    if(!hold||hold.token!==token)return;
    const {focus}=hold;
    hold=null;
    switching=false;
    document.body.inert=false;
    if(focus?.isConnected)focus.focus({preventScroll:true});
  }
  return {prepare,resume,get held(){return !!hold}};
})();
window.rillPrepareClose=windowClosing.prepare;
window.rillResumeClose=windowClosing.resume;
