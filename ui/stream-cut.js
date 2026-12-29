// A remote edit reuses Rust's exact separator and BOM handling. Only the
// affected original pages enter the existing draft and undo mechanisms.
const streamCut=(()=>{
  const size=text=>new TextEncoder().encode(text).length;
  function plan(data,value,trailing=0){
    const {records,text,span}=data;
    if(value.length>1048576||size(value)>1048576)throw Error('替换文本超过 1 MiB');
    const pages=records.map(({entry,before})=>{
      const current=pageEdits.get(entry.page);
      if((current?.text??entry.text)!==before||current&&current.original!==entry.text)
        throw Error('文稿内容已变化，请重新选择');
      return {page:entry.page,text:before};
    });
    const start=span.start.offset;
    const result=call({op:'streamEdit',pages,start,end:start+text.length,value});
    let bytes=0;
    const changes=result.pages.map(({page,text:after})=>{
      const slot=records[page-span.start.page];
      const {entry,before}=slot;
      const {offset,next,leftCR,rightLF,text:original}=entry;
      const n=size(after);
      if(n>1048576)throw Error('单段超过 1 MiB，请减少粘贴内容');
      if((bytes+=size(before)+n)>8*1024*1024)throw Error('撤销数据超过 8 MiB');
      pages[page-span.start.page].text=after;
      return {page,offset,next,leftCR,rightLF,original,before,after};
    });
    let units=result.caret-trailing,to;
    for(const {page,text:raw} of pages){
      const len=pagePlain(raw,page).length;
      if(units<len||units===len&&page===span.end.page){
        to={page,offset:units};break;
      }
      units-=len;
    }
    if(!to)throw Error('无法定位编辑后的插入点');
    return {changes,from:span.start,to,typing:false,added:result.caret-start,removed:text.length,
      selection:{before:{...span,remote:true},after:{start:to,end:to,direction:'none'}}};
  }
  function commit(item,value,trailing,queued){
    const data=queued?.data??item.data;
    const t=plan(data,queued?.value??value,queued?.trailing??trailing);
    if(queued?.margins){
      t.selection.before={...item.data.span,remote:true};
      t.selection.margins=queued.margins;
    }
    streamSelection.clear();
    if(!t.changes.length)return void flow.jump(t.to);
    restoreEdits(pageEdits,t.changes,'after');
    pageChanged.forEach(fn=>fn(t));
    status();
    flow.afterSpan(t.to,data.records.map(r=>r.entry));
  }
  function bind(field){
    let ime=false,committed,cancelEnd,confirmation;
    const marking=type=>type==='deleteByComposition'||type==='deleteCompositionText';
    // Soft keyboards can deliver a line break with null data and no
    // keydown. The original line separator is chosen by Rust on commit.
    const lineBreak=type=>type==='insertLineBreak'||type==='insertParagraph';
    const word=type=>type==='deleteWordBackward'||type==='deleteWordForward';
    const deletion=type=>word(type)||type==='deleteContentBackward'||type==='deleteContentForward';
    // Only the clipboard handler can authorize a cut after exact readback.
    // A trailing platform event has no proof that a transfer succeeded.
    const transfer=type=>type==='deleteByCut'||type==='deleteByDrag';
    function reset(){
      if(ime||field!==document.activeElement)return;
      field.value='\u2060';
      field.select();
    }
    function replace(value,backwards,typed,byWord){
      const accepted=streamInput.replace(value,backwards,typed,byWord);
      reset();
      return accepted;
    }
    function pendingHistory(e,undo){
      e.preventDefault();e.stopPropagation();
      if(undo){streamInput.cancel();reset()}
      else streamInput.hold();
    }
    field.addEventListener('keydown',e=>{
      if(ime||composing||shortcutTextInput(e)||e.defaultPrevented)return;
      if(streamInput.pending&&(e.ctrlKey||e.metaKey)&&!e.altKey){
        const key=e.key.toLowerCase();
        if(key==='z'||key==='y')return pendingHistory(e,key==='z'&&!e.shiftKey);
      }
      if((e.ctrlKey||e.metaKey||e.altKey)&&e.key==='Enter')return;
      if(['Backspace','Delete','Enter'].includes(e.key)){
        e.preventDefault();
        // Cmd+Backspace on macOS depends on the visual line. A hidden
        // selection cannot recover that boundary from the document text.
        const byWord=!e.metaKey&&!e.shiftKey&&e.ctrlKey!==e.altKey;
        if(streamInput.pending&&!byWord&&(e.ctrlKey||e.metaKey||e.altKey||e.shiftKey&&e.key==='Delete'))
          return notify('读取期间不支持该删除快捷键，已保留输入和保存请求');
        replace(e.key==='Enter'?'\n':'',e.key==='Backspace',false,byWord);
      }
    });
    field.addEventListener('paste',e=>{
      if(ime||composing||e.defaultPrevented)return;
      e.preventDefault();e.stopPropagation();
      const clip=e.clipboardData;
      if(!clip)return notify('无法访问剪贴板，已保留原选区');
      const selection=streamSelection.current;
      if(!selection||selection.store!==flow.store||state.readOnly||switching||pageBusy)return;
      const kind=streamClipboard.startKind(selection);
      const plain=plainPasteEvents.has(e)||streamClipboard.literal(kind);
      let text;
      try{
        if(!plain){
          text=clip.getData('text/markdown');
          // Without the start of the selection we cannot rule out a
          // literal block. Avoid inventing Markdown in unmounted text.
          if(!text&&kind&&kind!=='context-pending')text=richPasteEdit(clip)?.text;
        }
        text ||= clip.getData('text/plain');
      }catch{return notify('无法读取剪贴板，已保留原选区')}
      if(text)replace(text);
      else notify(plainPasteEvents.has(e)?'剪贴板中没有纯文本，已保留原选区':'请粘贴 Markdown 或纯文本');
    });
    field.addEventListener('cut',e=>{
      if(state.readOnly){e.preventDefault();return}
      // During a neighbour read the old clipboard data may already exist.
      // A cut of that stale range is not a further forward Delete key.
      if(streamInput.pending){e.preventDefault();e.stopPropagation();return streamInput.hold()}
      if(streamClipboard.copy(e))replace('');
    });
    field.addEventListener('compositionstart',()=>{
      clearTimeout(cancelEnd);
      committed=null;
      if(pageBusy||state.readOnly||switching)return;
      composing=ime=true;
      confirmation?.finish('');confirmation=null;
    });
    function finish(value){
      clearTimeout(cancelEnd);
      composing=ime=false;
      committed=value;
      const item=streamSelection.current;
      const as=item?.imeSave;
      if(item)delete item.imeSave;
      const accepted=value?replace(value):true;
      if(!value){streamInput.ready(item);reset()}
      flow.schedule();
      if(as!=null&&accepted)saveFile(as);
    }
    field.addEventListener('compositionend',e=>{
      if(!ime)return;
      // GTK may end the marked text before submitting the actual character
      // in insertFromComposition and a second, non-empty compositionend.
      // Keep earlier queued text and the save with this same selection.
      if(e.data)finish(e.data);
      else{
        clearTimeout(cancelEnd);
        cancelEnd=setTimeout(()=>{if(ime)finish('')},0);
      }
    });
    field.addEventListener('beforeinput',e=>{
      if(ime||e.isComposing||e.defaultPrevented||marking(e.inputType))return;
      if(transfer(e.inputType)){e.preventDefault();return}
      if(streamInput.pending&&['historyUndo','historyRedo'].includes(e.inputType))
        return pendingHistory(e,e.inputType==='historyUndo');
      if((e.inputType==='insertText'||lineBreak(e.inputType)||deletion(e.inputType))&&!e.cancelable){
        const finish=streamInput.reserve();
        confirmation=finish?{type:e.inputType,finish}:null;
      }else if(lineBreak(e.inputType)){
        confirmation=null;
        e.preventDefault();replace('\n');
      }else if(e.inputType==='insertText'&&e.data){
        confirmation=null;
        e.preventDefault();replace(e.data,false,true);
      }else if(e.inputType?.startsWith('delete')){
        confirmation=null;
        e.preventDefault();
        if(streamInput.pending&&!deletion(e.inputType))return streamInput.hold();
        replace('',e.inputType.endsWith('Backward'),false,word(e.inputType));
      }
    });
    field.addEventListener('input',e=>{
      if(marking(e.inputType))return;
      if(transfer(e.inputType)){reset();return}
      const prior=committed;
      committed=null;
      if(e.inputType==='insertFromComposition'&&e.data&&field.isConnected){
        if(ime)finish(e.data);
        else if(prior!==e.data)replace(e.data);
        return;
      }
      if(!ime&&!e.isComposing&&field.isConnected){
        if(confirmation&&(e.inputType==='insertText'||lineBreak(e.inputType)||deletion(e.inputType))){
          // A late delete must never turn a pending insertion or a
          // backspace with a different direction into a range deletion.
          if(deletion(e.inputType)&&confirmation.type!==e.inputType){reset();return}
          const confirm=confirmation.finish,typed=confirmation.type==='insertText'&&e.inputType==='insertText';
          confirmation=null;
          if(deletion(e.inputType))confirm('',e.inputType);
          else confirm(lineBreak(e.inputType)?'\n':e.data??(field.value==='\u2060'?'':field.value),null,typed);
          reset();
          return;
        }
        // Firefox dispatches one insertCompositionText after compositionend
        // has already submitted the candidate and reset this same field.
        // Recovery may instead have moved focus to a copyable field, so
        // the old target is still connected but no longer gets reset().
        // A fresh compositionstart always begins a new, independent commit.
        if(prior&&e.inputType==='insertCompositionText'&&e.data===prior&&
           (field.value==='\u2060'||document.querySelector('#stream-input-recovery[open]')))return;
        if(lineBreak(e.inputType))replace('\n');
        else if(e.data)replace(e.data,false,e.inputType==='insertText');
        else reset();
      }
    });
    hooks.status.push(()=>{field.readOnly=state.readOnly||pageBusy});
    return ()=>{
      clearTimeout(cancelEnd);
      committed=null;
      streamInput.interrupt();
      if(ime)ime=composing=false;
    };
  }
  return {bind,plan,commit};
})();
