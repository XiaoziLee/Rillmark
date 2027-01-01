// The clipboard needs the whole remote selection before a replacement
// can reuse its line endings and enter undo history. Keep committed input
// on that particular selection, never in projected DOM or an unrelated file.
const streamInput=(()=>{
  let pending;
  const valid=item=>item&&item===streamSelection.current&&item.store===flow.store&&
    !switching&&!pageBusy&&!state.readOnly&&!item.preview;
  function replacement({pair,replaced,value}){
    return pair&&replaced?pair.left+value+pair.right:value;
  }
  function cancel(){
    if(macReadInput.current)return macReadInput.current.cancel();
    if(!pending)return;
    pending=null;
    notify('已取消等待读取的输入，未替换选区');
  }
  // Only Escape and the explicit undo action discard queued text. A stale
  // reply, redraw or focus change can retire a selection without consent.
  // Detach both input and its deferred save before the dialog moves focus.
  function interrupt(){
    if(!pending)return;
    const value=replacement(pending);
    pending=null;
    recover('选区读取被中断，未应用输入或保存',value);
  }
  function recover(reason,value,item,trailing){
    if(!value)return notify(reason);
    // No source text is logged or written to disk on a failed read.
    const dialog=document.createElement('dialog'),message=document.createElement('p');
    dialog.id='stream-input-recovery';
    dialog.setAttribute('aria-label','保留未应用的输入');
    message.textContent=reason+'。原文未更改，请复制下方的文字后重试。';
    const field=document.createElement('textarea'),close=document.createElement('button');
    field.setAttribute('aria-label','未应用的文字');
    field.readOnly=true;field.value=value;
    field.cols=36;field.rows=4;
    close.textContent='关闭';
    close.onclick=()=>dialog.close();
    dialog.onclose=()=>dialog.remove();
    dialog.append(message,field);
    // Retry only a failed fetch on a fully resolved range. Reusing a
    // partial Shift-selection or an old save request could overwrite text.
    if(item?.readFailed&&valid(item)){
      const retry=document.createElement('button');
      const {store,span}=item;
      const current=()=>dialog.open&&valid(item)&&!composing&&!pending&&item.span===span;
      retry.textContent='重读并应用';
      message.setAttribute('role','status');
      message.textContent=reason+'。可重读原选区并应用下方文字，完成后请手动保存。';
      retry.onclick=async()=>{
        if(retry.disabled)return;
        retry.disabled=true;
        message.textContent='正在重新读取原选区…';
        try{
          const data=await streamSpan.read({store,span,edits:pageEdits,valid:current});
          if(!current())throw Error();
          streamCut.commit({...item,data},value,trailing);
        }catch(error){
          if(!dialog.open)return;
          retry.disabled=!current();
          message.textContent=retry.disabled?'选区或文稿已变化，请复制下方文字。':
            '再次读取失败，原文未更改。'+error.message;
          field.select();
          return;
        }
        dialog.close();
        active?.field?.focus({preventScroll:true});
        notify('已替换原选区，请手动保存');
      };
      dialog.append(retry);
    }
    dialog.append(close);
    document.body.append(dialog);
    dialog.showModal();field.select();
  }
  function ready(item){
    if(!pending||pending.item!==item||composing||pending.awaiting||pending.reading)return;
    if(!valid(item))return interrupt();
    if(!item.data&&!item.reason)return;
    const job=pending,{saveAs,pair,replaced,replay}=job,text=replacement(job);
    let planned;
    if(replay&&!item.reason){
      try{planned=streamDeletes.plan(job)}
      catch(error){pending=null;item.reason=error.message;return recover(item.reason,text)}
      if(planned.read){
        job.reading=true;
        planned.read.catch(()=>{if(pending===job)item.reason='相邻文字读取失败，未替换选区或保存'})
          .finally(()=>{if(pending===job){job.reading=false;ready(item)}});
        return;
      }
    }
    pending=null;
    // A pair on its own only adds markers. In particular, a failed read
    // must never offer to retry the marker as replacement text.
    if(pair&&!replaced){
      if(item.reason)return notify(item.reason+'，未插入配对符或保存');
      return streamFormat({op:'streamPair',...pair},'插入配对符',saveAs);
    }
    // Subsequent ordinary input replaces the still-selected inner text,
    // exactly as it would if the first key had not waited for disk.
    if(item.reason)return recover(item.reason,text,replay?null:item,pair?.right.length);
    try{streamCut.commit(item,text,pair?.right.length,planned)}
    catch(error){recover(error.message,text);return}
    if(saveAs!=null)saveFile(saveAs);
    if(planned?.skipped)notify('词边界无法确认或已到行边界，未按词删除。已保留其他输入');
    else if(saveAs==null)notify('已替换选区');
  }
  // A non-cancelable beforeinput is a proposal, not confirmed source.
  // Reserve the same range (and any pending save) even if its last page
  // arrives between browser events. Only input supplies committed text.
  function reserve(){
    const item=streamSelection.current;
    if(!valid(item)||composing)return;
    if(!pending)pending={item,value:'',bytes:0,empty:true};
    const ticket=pending.awaiting={};
    // If an input method never confirms, keep prior keystrokes recoverable
    // and tell the user how to abandon the request instead of guessing.
    const timer=setTimeout(()=>{
      if(pending?.awaiting===ticket)notify('正在等待系统确认输入。按 Esc 取消本次替换');
    },2000);
    return (value,deletion,typed)=>{
      clearTimeout(timer);
      if(pending?.awaiting!==ticket)return; // cancelled or superseded
      delete pending.awaiting;
      // Empty text alone cancels a proposal. A confirmed delete is
      // distinct, including a backspace on earlier pending input.
      if(value||deletion)return replace(value,deletion?.endsWith('Backward'),typed,deletion?.startsWith('deleteWord'));
      if(pending.empty)pending=null;
      else ready(pending.item);
    };
  }
  function replace(value,backwards=false,typed=false,word=false){
    const item=streamSelection.current;
    if(!valid(item)||composing)return;
    let pair;
    if(typed&&!pending?.replaced){
      try{pair=streamPair(value,pending?.pair)}
      catch(error){notify(error.message);return false}
      if(pair&&item.reason&&!pending){notify(item.reason);return false}
    }
    // A read can fail while an IME candidate is still marked, before
    // this selection ever had a committed character in the input queue.
    // Never discard that first commit. Avoid putting an oversized paste
    // into another textarea; it is still on the source clipboard.
    const fail=reason=>value.length<=1048576&&new TextEncoder().encode(value).length<=1048576
      ?recover(reason,value,item):notify('替换文本超过 1 MiB，未粘贴。请缩小范围并重新选择');
    if(item.reason&&!pending)return fail(item.reason);
    if(item.data&&!pending){
      if(pair)return streamFormat({op:'streamPair',...pair},'插入配对符');
      try{streamCut.commit(item,value)}catch(error){fail(error.message);return false}
      return true;
    }
    if(!pending){
      pending={item,value:'',bytes:0};
      notify('正在读取选区，输入将在读取后应用。按 Esc 取消');
    }
    if(pending.item!==item)return interrupt();
    delete pending.empty;
    delete pending.awaiting;
    if(pair){
      if(pair.left.length>32){
        notify('等待读取时最多嵌套 32 对符号');
        return ready(item);
      }
      pending.pair=pair;
      ready(item);
      return true;
    }
    try{streamDeletes.record(pending,value,backwards,word)}
    catch(error){
      const previous=replacement(pending);
      pending=null;
      item.reason=error.message;
      recover(item.reason,previous);
      return false;
    }
    pending.replaced=true;
    const encoder=new TextEncoder();
    // Keep the literal input recoverable until the word boundary can be
    // checked against the surrounding text, including unmounted pages.
    if(backwards&&!word&&pending.value){
      const [a]=graphemeAt(pending.value,pending.value.length-1);
      pending.bytes-=encoder.encode(pending.value.slice(a)).length;
      pending.value=pending.value.slice(0,a);
    }
    if(value.length>1048576||(pending.bytes+=encoder.encode(value).length)>1048576){
      const previous=replacement(pending);
      pending=null;
      item.reason='替换文本超过 1 MiB，未粘贴。请缩小范围并重新选择';
      recover(item.reason,previous);
      return;
    }
    pending.value+=value;
    ready(item);
    return true;
  }
  // A committed replacement owns the selection until every original byte
  // has been read. Do not let navigation silently change its destination.
  function hold(){
    if(macReadInput.current){
      notify('正在读取目标位置，按 Esc 可取消');
      return true;
    }
    if(!pending)return false;
    if(!composing&&!document.querySelector('dialog[open]')){
      const target=document.getElementById('stream-selection');
      if(target&&document.activeElement!==target)target.focus({preventScroll:true});
    }
    notify('请等待读取并应用选区输入，或按 Esc 取消输入');
    return true;
  }
  function deferSave(as,automatic){
    const move=macReadInput.current;
    if(move){
      if(!automatic){
        move.save=!!(as||move.save);
        notify('跳转并应用输入后保存');
      }
      return true;
    }
    if(document.querySelector('#stream-input-recovery[open]')){
      if(!automatic)notify('请先保留未应用的输入再保存');
      return true;
    }
    // A first IME candidate may own an unresolved range without a
    // committed character. Keep its save local to this selection, not
    // in the document-wide compositionend timeout.
    if(!pending){
      const item=streamSelection.current;
      if(!composing||!valid(item))return false;
      if(!automatic){
        item.imeSave=!!(as||item.imeSave);
        notify('结束输入后保存…');
      }
      return true;
    }
    if(!automatic){
      pending.saveAs=!!(pending.saveAs||as);
      notify('选区读取并应用输入后再保存');
    }
    return true;
  }
  return {replace,reserve,ready,cancel,interrupt,hold,deferSave,recover,get pending(){return !!pending||!!macReadInput.current},
    get recovering(){return !!document.querySelector('#stream-input-recovery[open]')}};
})();
