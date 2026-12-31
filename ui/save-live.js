// Keep the submitted immutable page records while the desktop worker copies
// unchanged ranges. Only the final, bounded delta needs an exclusive edit lock.
const livePageSave=(()=>{
  let serial=0,ime=false,cancel;
  const current=()=>pendingSave?.live;
  const matches=info=>info&&info.documentId===documentId&&info.id===current()?.id&&current()?.documentId===documentId;
  function start(snapshot,prior){
    const edits=snapshot??pageEdits;
    if(!fileInfo.liveSave||fileInfo.recovered||!edits.size)return false;
    // UTF-16 length never exceeds UTF-8 bytes. A document that might shrink
    // into a regular buffer uses the original, fully locked save protocol.
    let minimum=fileInfo.size;
    for(const edit of edits.values())minimum+=edit.text.length-(edit.next-edit.offset);
    if(!Number.isSafeInteger(minimum)||minimum<=LIMIT)return false;
    pageHistory.checkpoint();
    const job=pendingSave.live={id:++serial,documentId,phase:'copying',snapshot:snapshot??new Map(pageEdits)};
    const patches=Array.from(edits.values(),({page,original,text})=>({page,original,text})).sort((a,b)=>a.page-b.page);
    let history,redo;
    if(fileInfo.liveUndo){
      if(snapshot){
        const undo=patches.map(({page,original,text})=>({page,original:text,text:original}));
        history=[undo,...prior].slice(0,12);
        job.branched=true;
      }else ({history,redo}=pageHistory.pendingHistory(job));
    }
    status();
    send('liveSavePages',{id:job.id,page:flow.cursor().page,history,redo,patches});
    notify(pendingSave.automatic?'正在自动保存，可继续编辑':'正在保存，可继续编辑');
    return true;
  }
  function delta(snapshot,edits){
    const encoder=new TextEncoder(),patches=[];
    let budget=2*1024*1024;
    function add(page,original,text){
      if(original===text)return;
      if(patches.length>=32||original.length+text.length>budget||
         (budget-=encoder.encode(original).length+encoder.encode(text).length)<0)
        throw Error('保存期间修改较多，未替换原件，请重新保存');
      patches.push({page,original,text});
    }
    // Undo may have deleted records from the current map. The disk snapshot
    // will then contain an edit which must be undone in the new generation.
    for(const [page,prior] of snapshot)
      add(page,prior.text,edits.get(page)?.text??prior.original);
    for(const [page,edit] of edits)
      if(!snapshot.has(page))add(page,edit.original,edit.text);
    return patches.sort((a,b)=>a.page-b.page);
  }
  function request(){
    const job=current();
    if(!job||!['copying','prepared'].includes(job.phase))return;
    pageHistory.checkpoint();
    try{
      const changes=delta(job.snapshot,pageEdits);
      job.checkpoint=changes.length?changes:undefined;
      notify(changes.length?'已排队保存当前修改':'正在保存当前版本');
    }catch{
      job.checkpoint=undefined;
      notify('待保存的修改较多，请在本次保存结束后再按 ⌘S');
    }
  }
  // Only Rust knows where old byte ranges now live. Use the separately
  // projected save point, never the later recovery draft, for the next copy.
  function repeat(checkpoint,prior){
    const owner=documentId,store=flow.store;
    queueMicrotask(()=>{
      if(owner!==documentId||store!==flow.store||pendingSave||switching)return;
      if(!checkpoint||pageBusy||composing||streamInput.pending||streamInput.recovering||
         state.readOnly||diskChanges.conflict()){
        notify('未能继续保存，请检查当前文稿并重新保存');return;
      }
      if(!checkpoint.length)return;
      const snapshot=new Map(checkpoint.map(p=>[p.page,p]));
      if(snapshot.size===pageEdits.size&&checkpoint.every(p=>pageEdits.get(p.page)?.text===p.text))
        return saveFile();
      // The current screen can even be clean if the user undid everything
      // since the first request. Keep it as the delta above the new save.
      desktopAutoSave.cancel();
      pendingSave={automatic:false,as:false,large:true};
      try{
        flushDraft();
        if(!start(snapshot,prior))endSave('文件大小已变化，请检查当前文稿并重新保存');
      }catch(err){endSave(err.message||'未能继续保存，请重新保存')}
    });
  }
  function abort(reason){
    const job=current();
    if(!job||job.phase==='aborting'||job.phase==='committing')return;
    try{
      send('abortLiveSave',{id:job.id});
      job.phase='aborting';job.reason=reason;
      status();
    }catch{notify('暂时无法取消保存，请稍后重试')}
  }
  function finish(job){
    if(job!==current()||job.phase!=='prepared'||job.documentId!==documentId)return;
    // Wait for committed input, including table cells, and any other operation
    // already owning the editing lock. Polling also covers native dialogs.
    const item=streamSelection.current;
    if(item?.preview){
      job.selectionDeadline=null;
      setTimeout(()=>finish(job),65);return;
    }
    job.selectionDeadline??=performance.now()+1200;
    const reading=item&&!item.data&&!item.reason&&performance.now()<job.selectionDeadline;
    if(ime||composing||streamInput.pending||pageBusy||reading||document.querySelector('dialog[open]')){
      setTimeout(()=>finish(job),65);return;
    }
    try{
      const patches=delta(job.snapshot,pageEdits);
      if(item?.data?.text)job.remote={text:item.data.text,direction:item.span.direction};
      if(!item)job.late=pageHistory.lateEdit(patches);
      // The viewport may be hundreds of MiB away. Only the original
      // keyboard owner can supply the point for the final input handoff.
      const away=flow.parkedSource();
      job.cell=item?null:away?.cell??streamGridPath.capture(true);
      if(away)job.reading=flow.readingBookmark(job.snapshot);
      job.start=job.remote?item.span.start:item?.focus??job.cell?.point??away?.point??flow.cursor();
      const field=active?.field??away?.owner.field;
      job.editing=!!field;
      job.length=field?field.selectionEnd-field.selectionStart:0;
      job.direction=field?.selectionDirection;
      job.raw=state.raw;
      flushDraft();
      job.locked=true;
      job.input=macSaveInput.begin(job.cell,item?(job.remote??{}):null,away);
      lockPage(true);
      send('finishLiveSave',{id:job.id,page:job.start.page,patches,checkpoint:job.checkpoint});
      job.phase='committing';
    }catch(err){
      if(job.locked){
        job.locked=false;lockPage(false);job.input?.apply(job.input.at,false);
      }
      abort(err.message||'未能完成保存，请重新保存');
    }
  }
  function receive(info){
    if(!matches(info))return;
    const job=current();
    if(info.status==='failed'){
      const fail=()=>{
        if(job!==current())return;
        endSave(info.message||'未能保存文件');
        job.input?.apply(job.input.at,false);
      };
      return job.input?job.input.settle(fail):fail();
    }
    if(info.status==='aborted'){
      endSave(job.reason);
      if(!job.reason)notify('已取消保存');
    }else if(info.status==='prepared'&&job.phase==='copying'){
      job.phase='prepared';
      finish(job);
    }
  }
  function accept(info){
    return matches(info.live)&&current().phase==='committing'&&info.saved===true&&info.documentId>documentId;
  }
  function resume({live,page,text}){
    const job=current(),restoreLists=macListStarts.saved(live,page,text);
    function local(point){
      const mapped=live.positions.find(p=>p.from===point.page);
      if(mapped?.page===page)return mapped.offset+point.offset;
      // store.point has right affinity at a seam. A caret immediately after
      // the inserted text can therefore belong to an untouched neighbour.
      if(!point.offset&&point.page>0){
        const prior=point.page-1;
        const previous=live.positions.find(p=>p.from===prior);
        const raw=pageEdits.get(prior)?.text??job.snapshot.get(prior)?.original;
        if(previous?.page===page&&raw!=null)return previous.offset+pagePlain(raw,prior).length;
      }
      if(!live.positions.length&&point.page===page)return point.offset;
      return null;
    }
    // The visible text didn't change when the snapshot was committed. Its
    // UTF-16 selection length is invariant even if both byte edges moved.
    const a=local(job.start),b=a==null?null:a+job.length;
    let again;
    function apply(pos){
      if(job.input){
        job.input.apply(pos,true);
        if(pos!=null&&job.reading&&!job.input.continued)
          void flow.restoreReading(job.reading,live.positions);
      }else again?.();
    }
    function restore(){
      const pos=job.editing&&a!=null?Math.min(a,state.text.length):null;
      const end=pos==null?null:Math.min(b,state.text.length);
      draw(pos,end);
      editCommands.orient(job.direction);
      pageHistory.rebase(live.patches,page,pos,end,job.direction,null,job.late);
      apply(a);
      if(!job.editing&&a!=null&&a>0){
        const point=flow.store.point(Math.min(a,state.text.length));
        void flow.jump(point,point,false);
      }
    }
    return {raw:job.raw,async draw(){
      restoreLists?.();
      // The anchor of the focused source page describes saved bytes only
      // when there are no newer edits between the snapshot and the reply.
      const position=!live.patches.length&&live.positions.find(p=>p.page===page&&p.from===job.start.page);
      const anchor=position&&{...position,text};
      pageHistory.restoreWide(job,live);
      const back=pageHistory.restoreHistory(live.history,false,job.spans?.undo,anchor);
      const ahead=!job.branched&&!live.patches.length?
        pageHistory.restoreHistory(live.redo,true,job.spans?.redo,anchor):null;
      if(job.checkpoint||job.input){
        const prior=fileInfo.liveUndo&&(job.checkpoint||job.input?.requested)?pageHistory.pendingHistory().history:[];
        if(job.checkpoint)again=()=>repeat(live.checkpoint,prior);
        if(job.input){
          job.input.after=again;
          job.input.repeat=point=>repeat(point,prior);
        }
      }
      if(job.cell){
        draw();
        const late=pageHistory.rebase(live.patches,page,null,null,null,null,job.late,back);
        if(job.input?.marked){
          lockPage(true);
          await new Promise(resolve=>job.input.settle(resolve));
          lockPage(false);
        }
        const found=a!=null&&await streamGridPath.saved({...job.cell,pendingInput:job.input},
          {from:job.start.page,page,offset:a-job.start.offset});
        const restoreCells=live.patches.length?[late]:[back,ahead];
        if(found&&restoreCells.some(Boolean)){
          const cell=streamGridPath.capture();
          for(const restore of restoreCells)restore?.(job.cell,cell);
        }
        apply(found?a:null);
        return;
      }
      if(job.remote&&a!=null){
        draw();
        const store=flow.store;
        lockPage(true);
        let data,timer,stop;
        const cancelled=new Promise((_,reject)=>{
          stop=()=>reject(Error('选区恢复已取消'));
          timer=setTimeout(stop,4000);
        });
        function escape(e){
          if(e.key==='Escape'&&store===flow.store&&!job.input?.marked&&!e.isComposing){
            e.preventDefault();e.stopPropagation();stop();
          }
        }
        document.addEventListener('keydown',escape,true);
        try{
          data=await Promise.race([cancelled,streamSpan.remap({store,edits:pageEdits,page,offset:a,...job.remote,
            valid:()=>store===flow.store&&pageBusy&&!!timer})]);
        }catch{
          if(store===flow.store)notify('已保存，未能恢复完整选区');
        }finally{
          clearTimeout(timer);timer=null;
          document.removeEventListener('keydown',escape,true);
          if(job.input?.marked)await new Promise(resolve=>job.input.settle(resolve));
          if(store===flow.store)lockPage(false);
        }
        if(store!==flow.store)return;
        if(!data)return restore();
        pageHistory.rebase(live.patches,page,null,null,null,data.span);
        streamSelection.restore(data.span,data);
        apply(a);
        return;
      }
      function commit(){
        if(!job.input)return restore();
        // The native reply may arrive while the marked range still belongs
        // to the IME. Never move its focus until the last input has landed.
        const input=job.input;
        if(input.marked)lockPage(true);
        input.settle(()=>{
          if(pageBusy)lockPage(false);
          restore();
        });
      }
      if(b==null||b<=state.text.length)return commit();
      // An edit before this section can push the caret or the end of the
      // selection past the new page edge. Fetch only the missing suffix.
      draw();
      const store=flow.store,records=store.pieces.map(p=>p.entry);
      let units=state.text.length;
      lockPage(true);
      try{
        while(units<b&&records.length<16&&page+records.length<store.total){
          const [entry]=await store.fetch(page+records.length,1);
          if(store!==flow.store)return;
          records.push(entry);
          units+=pagePlain(pageEdits.get(entry.page)?.text??entry.text,entry.page).length;
        }
      }catch{
        if(store===flow.store)notify('已保存，未能恢复完整选区');
      }finally{
        if(store===flow.store)lockPage(false);
      }
      if(store!==flow.store)return;
      state.text=store.bind(records);
      restoreLists?.(store.pieces);
      commit();
    }};
  }
  if(desktop){
    // New typing invalidates old redo even if it was itself undone before
    // the worker replied and the submitted and current bytes match again.
    pageChanged.push(change=>{const job=current();if(change&&job)job.branched=true});
    hooks.start.push(()=>{
      cancel=button('#files','取消保存','取消后台写入，保留所有编辑',()=>abort(),'cancel-live-save');
      cancel.hidden=true;
      paper.addEventListener('compositionstart',()=>{ime=true},true);
      paper.addEventListener('compositionend',()=>{ime=false},true);
      resetHooks.push(()=>{ime=false});
    });
    hooks.status.push(()=>{
      const job=current();
      if(cancel)cancel.hidden=!job||job.locked||job.phase==='aborting';
    });
  }
  return {start,request,receive,accept,resume};
})();
