// Timed saves update the document on disk. Recovery snapshots in files.js
// have their own lifecycle and continue even if a timed save is paused.
const desktopAutoSave=(()=>{
  const key='rillmark.autoSave', intervals=[0,1,5,15];
  let minutes=0, named=false, paused=false, ime=false, timer=null;
  let choices, hint, includeButton, includeLarge=false, lastEdit=0;
  if(desktop){
    try{
      const saved=JSON.parse(localStorage.getItem(key));
      if(intervals.includes(saved?.minutes))minutes=saved.minutes;
      includeLarge=minutes>0&&saved?.large===true;
    }catch{}
    resetHooks.push(()=>{
      cancel();
      // A new document has no size. An opened empty file has size zero.
      named=!fileInfo.recovered&&!fileInfo.imported&&Number.isSafeInteger(fileInfo.size)&&fileInfo.size>=0;
      paused=ime=false;
      lastEdit=0;
    });
    pageChanged.push(()=>{lastEdit=Date.now()});
    hooks.status.push(schedule);
    paper.addEventListener('compositionstart',()=>{ime=true},true);
    paper.addEventListener('compositionend',()=>{ime=false},true);
  }
  function cancel(){
    clearTimeout(timer);
    timer=null;
  }
  function eligible(){
    // A temporary disk warning clears only after the native host sees the
    // original stamp again. Never clear a failed write on a metadata reply.
    return minutes&&named&&!paused&&!diskChanges.conflict()&&!state.readOnly&&
      (!state.large||includeLarge)&&dirty&&pendingSave===null;
  }
  function schedule(){
    refresh();
    if(!eligible())return cancel();
    // The interval starts with the first edit, even if typing continues.
    if(timer===null)timer=setTimeout(tick,minutes*60000);
  }
  function tick(){
    timer=null;
    if(!eligible())return;
    // Avoid starting during composition. Older hosts and documents that
    // may shrink below the paging threshold require an exclusive lock.
    if(switching||pageBusy||ime||composing||document.querySelector('dialog[open]')||
       (state.large&&Date.now()-lastEdit<2000)){
      timer=setTimeout(tick,1000);
      return;
    }
    saveFile(false,true);
  }
  function saved(){
    named=true;
    paused=false;
  }
  function failed(){
    paused=true;
    cancel();
    refresh();
  }
  function refresh(){
    if(!hint)return;
    const label=!minutes?'仅手动写入原件，本机恢复草稿仍会暂存。':
      paused?'此文稿已暂停自动保存，请手动保存或另存。':
      diskChanges.conflict()?'原件状态有变化。确认原件恢复后，自动保存会重新计时。':
      !named?'未命名文稿、恢复副本和导入副本需先手动保存。':
      state.large&&!includeLarge?'此大文稿仍需手动保存。':
      state.readOnly?'只读模式下暂停自动保存。':
      '修改后按间隔写入已命名文稿。';
    if(hint.textContent!==label)hint.textContent=label;
  }
  function showSettings(){
    for(const button of choices)button.setAttribute('aria-pressed',String(+button.value===minutes));
    includeButton.disabled=!minutes;
    includeButton.setAttribute('aria-pressed',String(includeLarge));
    refresh();
  }
  function change(value,large=includeLarge){
    minutes=value;
    includeLarge=minutes>0&&large;
    showSettings();
    cancel();schedule();
    try{localStorage.setItem(key,JSON.stringify({minutes,large:includeLarge}))}
    catch{notify('自动保存设置仅本次有效')}
  }
  function mount(panel){
    if(!desktop)return;
    const row=document.createElement('section');
    row.id='autosave-options';row.className='theme-options';
    row.setAttribute('role','group');row.setAttribute('aria-label','自动保存原件');
    row.innerHTML='<span>自动保存原件</span>';
    choices=intervals.map(value=>{
      const item=document.createElement('button');
      item.id='autosave-'+value;
      item.type='button';item.value=value;
      item.textContent=value?value+' 分钟':'关闭';
      item.onclick=()=>change(value);
      row.append(item);
      return item;
    });
    hint=document.createElement('span');
    hint.id='autosave-note';hint.setAttribute('role','status');
    includeButton=document.createElement('button');
    includeButton.id='autosave-large';includeButton.type='button';
    includeButton.textContent='包括大文稿（超过 2 MiB）';
    includeButton.onclick=()=>change(minutes,!includeLarge);
    const warning=document.createElement('span');
    warning.id='autosave-large-note';
    warning.textContent='大文稿停笔 2 秒后开始保存，复制时可继续输入，提交时短暂暂停。另存或缩小至普通文稿时全程暂停。保存后清空先前撤销记录。';
    includeButton.setAttribute('aria-describedby',warning.id);
    row.append(hint,includeButton,warning);
    panel.append(row);
    showSettings();
  }
  return {mount,cancel,saved,failed,diskChanged:schedule};
})();
