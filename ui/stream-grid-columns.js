const streamGridColumns=(()=>{
  let pending,version=0;
  const stale='表格已变化，请重新选择单元格';
  const alignments={none:'默认对齐',left:'左对齐',center:'居中对齐',right:'右对齐'};
  // An identical header can occur in two adjacent tables. For a carried
  // table, locate the precise line given by the original scanner.
  async function origin(owner,store,valid){
    const {blockStart,blockPage,header}=owner.block.gridPart;
    if(blockPage==null){
      const current=state.text.slice(blockStart,blockStart+4097).split('\n',2).join('\n');
      if(current!==header&&owner.fragmentCell.input.dataset.row!=='0')throw Error(stale);
      return {...store.point(blockStart),header:current};
    }
    const head=store.pieces[0].page;
    const here=flow.cachedContext(head)??await flow.readContext(head);
    if(!valid()||here?.blockKind!=='table'||here.blockPage!==blockPage||
       here.tableHead!==header||blockPage>=head)throw Error(stale);
    const base=blockPage?flow.cachedContext(blockPage)??await flow.readContext(blockPage):{line:1};
    if(!valid()||!base||here.blockLine<base.line||
       here.blockLine===base.line&&base.continued)throw Error(stale);
    return {page:blockPage,line:here.blockLine-base.line,header};
  }
  function commit(plan,snap){
    const {changes,records,target}=plan;
    if(state.large){
      restoreEdits(pageEdits,changes,'after');
      const transaction={changes,from:snap.point,to:target.point,typing:false,added:0,removed:0};
      pageChanged.forEach(fn=>fn(transaction));
      // The planner already read the changed window. Never depend on a
      // second disk read for the first paint after committing the change.
      flow.afterSpan(target.point,records,false);
      status();
      streamGridPath.restore(target);
    }else{
      const before=snap.point.offset+1,after=target.point.offset+1;
      editCommands.record([before,before,'none'],[after,after,'none'],
        ()=>replaceRange(0,state.text.length,changes[0].after));
      draw(after,after,{fragmentRow:target.point.offset,col:target.col,selection:target.selection,still:true});
    }
  }
  async function open(input,action,swap){
    if(pending||composing||state.readOnly||switching||pageBusy||!input.isConnected||
      active?.fragmentCell?.input!==input)return;
    if(flow.reading||pendingSave!==null)return notify('文稿正在读取或保存，请稍后重试');
    const owner=active,store=flow.store,epoch=version,source=state.text;
    const snap=streamGridPath.capture(),deleting=action==='delete';
    if(!snap||!store)return;
    const moving=!!swap||action==='moveLeft'||action==='moveRight';
    // A grip can be on a different column from the focused editor. Keep
    // the original capture for cancellation, and use the grip for staging.
    const selected=swap?{...snap,col:swap.from}:snap;
    const alignment=alignments[action];
    const dialog=document.createElement('dialog');
    dialog.id='stream-grid-columns';
    dialog.setAttribute('aria-labelledby','stream-column-title');
    dialog.innerHTML='<strong id="stream-column-title"></strong><output aria-live="polite">正在核对完整表格…</output>'+
      '<div><button type="button" autofocus>取消</button><button type="button" disabled></button></div>';
    const [cancel,accept]=dialog.querySelectorAll('button'),output=dialog.querySelector('output');
    const column='第 '+(selected.col+1)+' 列';
    dialog.querySelector('strong').textContent=alignment?column+'改为'+alignment:
      swap?column+'与第 '+(swap.to+1)+' 列互换':
      moving?column+'与第 '+(snap.col+(action==='moveLeft'?0:2))+' 列互换':
      deleting?'删除整表的'+column:
      '在'+column+(action==='before'?'左侧':'右侧')+'插入一列';
    accept.textContent=alignment?'确认对齐':moving?'确认移动列':deleting?'确认删除列':'确认插入列';
    if(alignment)output.textContent='正在核对原始表头…';
    function valid(){
      return dialog.open&&pending===close&&version===epoch&&store===flow.store&&owner===active&&
        state.text===source&&!state.readOnly&&!composing&&!switching&&pageBusy&&pendingSave===null;
    }
    function close(restore=true){
      if(pending!==close)return;
      pending=null;
      dialog.close();dialog.remove();
      if(store!==flow.store)return;
      if(pageBusy)lockPage(false);
      if(restore)streamGridPath.cancelled(snap);
    }
    pending=close;
    cancel.onclick=()=>close();
    dialog.oncancel=e=>{e.preventDefault();close()};
    dialog.onkeydown=e=>e.stopPropagation();
    document.body.append(dialog);
    dialog.showModal();
    lockPage(true);
    try{
      const start=await origin(owner,store,valid);
      const prepare=alignment?streamGridColumnPlan.align:streamGridColumnPlan.prepare;
      const plan=await prepare({store,edits:pageEdits,origin:start,
        snap:selected,action,valid,dense:state.large?null:source,
        progress:count=>{output.textContent='已核对 '+count+' 个数据行，可随时取消'}});
      if(!valid())throw Error(stale);
      if(swap&&swap.from===snap.col)plan.target.selection=snap.selection;
      // Count actual edited pages, including earlier changes in the same
      // page. A desktop host can keep some wide operations when the saved
      // boundaries stay identical, but only after checking the staged file.
      const wide=desktop&&state.large&&pageHistory.exceedsSave(plan.changes);
      const summary=alignment?'只修改表头分隔行的对齐标记。数据行保持原样。':
        '将修改表头和 '+plan.rows+' 个数据行。'+
        (deleting?'此列有 '+plan.filled+' 个非空数据格。':moving?'对齐方式会随列移动。':'');
      output.textContent=summary+(wide?
        '\n本次操作超过常规跨保存撤销上限（2 MiB 或 32 个区段）。保存前可一次撤销，手动或自动保存后可能无法撤销。建议先备份。':
        '\n可用一次撤销恢复。');
      accept.disabled=false;
      accept.onclick=()=>{
        if(!valid()||flow.reading||plan.changes.some(change=>
          (pageEdits.get(change.page)?.text??change.original)!==change.before)){
          close();return notify(stale);
        }
        close(false);
        commit(plan,snap);
        notify(alignment?'已修改整列对齐，可撤销':moving?'已移动一列，可撤销':deleting?'已删除一列，可撤销':'已插入一列，可撤销');
      };
    }catch(error){
      if(pending!==close)return;
      output.textContent=error.message;cancel.textContent='返回';accept.hidden=true;
    }
  }
  hooks.start.push(()=>{
    pageChanged.push(()=>{version++});
    pageReset.push(()=>{version++;pending?.(false)});
  });
  function swap(input,from,to){
    if(from!==to)return open(input,'swapColumn:'+to,{from,to});
  }
  return {open,swap,alignments};
})();
