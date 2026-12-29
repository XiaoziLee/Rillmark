// Poll only the foreground desktop document. No poll can replace editor
// contents, steal focus from an IME session or complete a foreground save.
const diskChanges=(()=>{
  let serial=0,task,timer,bound=false,returning=false,warning,change,dialog,pinned,pinnedPage,deferDraft=false;
  // Checking metadata never needs the editor field. A modal action or
  // draft flush, however, must wait for the IME to commit its marked text.
  const monitoring=()=>desktop&&bound&&!pageBusy&&!pendingSave&&!switching;
  const ready=()=>monitoring()&&!composing;
  const visible=()=>document.visibilityState==='visible'&&document.hasFocus();
  const available=()=>ready()&&!document.querySelector('dialog[open]');
  function schedule(delay=4000){
    clearTimeout(timer);
    if(!desktop||!bound||!visible())return;
    timer=setTimeout(()=>{schedule();check(false)},delay);
  }
  function clear(){
    clearTimeout(task?.timer);
    task=change=pinned=null;pinnedPage=undefined;deferDraft=returning=false;
    if(warning)warning.hidden=true;
    dialog?.close();
    dialog?.remove();
    dialog=null;
  }
  function saved(){
    clear();
    bound=true;
    schedule();
  }
  function relocated(){
    if(!desktop||!bound)return;
    // The host checks the clean source and retires its pending work when
    // a containing directory or file moves. No old reply is guaranteed.
    clear();
    schedule(400);
  }
  // Ask for the saved originals, not the current edits. Keep the sample
  // bounded, including when a long document has thousands of modified pages.
  function samples(){
    if(!state.large)return [];
    const rows=new Map(pinned||[]);
    function add(page,text){
      if(rows.size<16&&!rows.has(page)&&typeof text==='string')rows.set(page,text);
    }
    const pieces=flow.store?.pieces||[];
    const current=flow.store?flow.cursor().page:fileInfo.page;
    add(current,pageEdits.get(current)?.original??pieces.find(p=>p.page===current)?.entry.text);
    for(const {page,original} of pageEdits.values()){
      add(page,original);
      if(rows.size===16)break;
    }
    for(const {page,entry} of pieces)add(page,entry.text);
    if(!rows.size)add(fileInfo.page,fileInfo.text);
    return [...rows];
  }
  function check(manual){
    if(!monitoring()||document.querySelector('dialog[open]')||(manual&&composing)){
      if(manual)notify(bound?'请等待当前操作完成':'请先打开或保存本机文稿');
      return;
    }
    if(!manual&&!visible())return;
    // The worker may already have read the metadata before the user
    // requested a check. Queue a fresh probe after that single flight.
    if(task){if(manual)task.again=true;return}
    // A sync client can rewrite a file without changing its length or
    // observable timestamp. On return to dirty work, check saved bytes once.
    // Keep normal polls metadata-only. Never dismiss a pinned conflict here.
    const compare=manual||returning&&dirty&&!composing&&!pinned;
    if(manual||!dirty||!composing)returning=false;
    const bases=compare?samples():undefined;
    if(compare&&state.large&&pageEdits.size){
      // Snapshot references, never concatenated content. Prioritize any
      // conflicting originals, then cover every edited page exactly once.
      const originals=new Map(bases);
      for(const {page,original} of pageEdits.values()){
        if(!originals.has(page))originals.set(page,original);
      }
      return nextBatch({manual,originals,rows:originals.entries(),count:0});
    }
    request(manual,bases);
  }
  function nextBatch(series){
    const bases=[];
    while(bases.length<16){
      const row=series.rows.next();
      if(row.done)break;
      bases.push(row.value);
    }
    request(series.manual,bases,series);
  }
  function request(manual,bases,series){
    const id=++serial;
    task={id,manual,bases,series,owner:documentId,timer:setTimeout(()=>{
      receive({id,type:'diskCheck',documentId,status:'busy'});
    },15000)};
    try{send('checkDisk',{id,bases})}
    catch{receive({id,documentId,status:'busy'})}
  }
  function receive(info){
    if(info.type==='diskPreview'){dialog?.previewed(info);return}
    if(!task||info.documentId!==task.owner||task.id!==info.id)return;
    const {manual,owner,again,bases,series}=task;
    clearTimeout(task.timer);
    task=null;
    if(documentId!==owner||!monitoring())return;
    if(dialog?.open){
      // The user opened a comparison after this poll started. Its own
      // preview has a separate revision ticket, checked again on reload.
      dialog.recheck=true;
      return;
    }
    // Pin before dispatching a queued check. In the meantime the user may
    // have scrolled or undone edits, so samples() could now name other pages.
    if(bases&&info.status==='modified'&&info.checked===bases.length){
      pinned=bases;
      const n=info.mismatchPage;
      pinnedPage=state.large&&Number.isSafeInteger(n)&&bases.some(([page])=>page===n)?n:undefined;
    }
    const followup=again&&available();
    if(followup)check(true);
    if(info.status==='current'){
      if(followup)return;
      if(series){
        // No partial success (including a timeout or a shorter count) can
        // resume automatic saves or clear an earlier confirmed mismatch.
        if(info.checked!==bases.length){
          if(manual)notify('原件核对未完成，请重试');
          return;
        }
        // Yield between reads when focus moves or the IME starts. The next
        // foreground check will snapshot the then-current set of edits.
        if(!manual&&(!visible()||composing)){
          returning=dirty;
          return;
        }
        series.count+=bases.length;
        if(series.count<series.originals.size)return nextBatch(series);
        for(const {page,original} of pageEdits.values()){
          if(series.originals.get(page)===original)continue;
          if(manual)notify('修改范围已变化，请重新核对磁盘原件');
          else returning=dirty;
          return;
        }
      }
      // A metadata-only poll cannot disprove a content mismatch. Retain
      // the original sample for the next explicit check, even after scrolling.
      if(pinned&&(!manual||info.checked!==bases.length)){
        if(manual)notify('上次发现的正文差异仍需核对');
        return;
      }
      if(change){
        clear();
        desktopAutoSave.diskChanged();
      }
      if(manual)notify(info.checked===0?'磁盘原件全文没有变化':
        info.checked>0?'已核对 '+(series?.count??info.checked)+' 个区段，内容没有变化，未检查其余区段':'原件的文件信息没有变化');
      return;
    }
    const message={
      modified:'磁盘文稿已更新',
      missing:'原件已移动或删除',
      unavailable:'原件暂不可用'
    }[info.status];
    if(!message){
      if(manual&&!followup)notify('暂时无法检查原件，请稍后重试');
      return;
    }
    const first=!change,updated=change?.status!==info.status;
    change={...info,message};
    if(first){
      desktopAutoSave.diskChanged();
      if(composing)deferDraft=true;
      else flushDraft();
    }
    if(updated)warning.textContent=message+' · 查看';
    if(first)warning.hidden=false;
    if(manual&&!followup)review();
  }
  function review(){
    if(!available()||!change)return;
    dialog?.remove();
    const box=dialog=document.createElement('dialog');
    box.id='disk-review';
    box.setAttribute('aria-labelledby','disk-title');
    box.innerHTML=`<header><strong id="disk-title"></strong><button aria-label="关闭外部更改">×</button></header>
      <p class="disk-file"></p><p class="disk-description"></p>
      <div class="disk-actions"><select aria-label="对照区段" hidden></select>
        <button id="disk-compare">查看差异</button></div>
      <div class="disk-diff"></div>
      <footer><button id="disk-keep">保留当前编辑</button><button id="disk-copy">另存本地副本…</button>
        <button id="disk-backup">备份修改区段…</button><button id="disk-reload" hidden>重载磁盘文稿…</button></footer>`;
    const get=key=>box.querySelector(key);
    get('strong').textContent=change.message;
    get('.disk-file').textContent=state.name;
    get('.disk-description').textContent=(dirty?'你有未保存的修改。':'')+
      '自动保存已暂停。'+(state.large?'原件变化后无法保证恢复未读区段。备份会单独保存所有修改区段的原文与编辑结果。':'可继续编辑，或将当前内容另存到其他位置。');
    const compare=get('#disk-compare'),selector=get('select'),panel=get('.disk-diff');
    const reload=get('#disk-reload'),backup=get('#disk-backup');
    const owner=documentId,pages=new Map();
    get('.disk-actions').hidden=change.status!=='modified';
    if(state.large){
      for(const p of flow.store?.pieces||[])pages.set(p.page,p.raw);
      for(const edit of pageEdits.values())pages.set(edit.page,edit.text);
      // The user might have scrolled away and undone this edit. Only put
      // its saved original in the comparison, never back into the document.
      if(pinnedPage!==undefined&&!pages.has(pinnedPage)){
        pages.set(pinnedPage,pinned.find(([page])=>page===pinnedPage)[1]);
      }
      for(const page of [...pages.keys()].sort((a,b)=>a-b)){
        const label='第 '+(page+1)+' 区段'+(pageEdits.has(page)?' · 已修改':'');
        selector.add(new Option(label+(page===pinnedPage?' · 上次核对有差异':''),String(page)));
      }
      selector.value=String(pinnedPage??(flow.store?flow.cursor().page:fileInfo.page));
      selector.hidden=pages.size<2;
    }
    let pending,preview;
    function submit(reopen){
      if(!ready()||!box.open||box!==dialog||owner!==documentId)return;
      if(reopen?(!preview||pending):(!dirty||!state.large))return;
      // The native host only accepts a reload against its latest preview.
      // Supply the live buffer, not a potentially stale comparison snippet.
      const action=reopen?{preview}:{};
      if(dirty){
        action.local=state.large?{
          kind:'pages',patches:sortedPatches().map(({page,text,original})=>({page,text,original}))
        }:{kind:'text',text:serialized()};
      }
      flushDraft();
      box.close();
      switchDocument('diskAction',action);
    }
    reload.textContent=dirty?'备份并重载…':'重载磁盘文稿…';
    reload.onclick=()=>submit(true);
    backup.hidden=!state.large||!dirty;
    backup.onclick=()=>submit(false);
    function inspect(){
      if(!ready()||pending||!box.open||box!==dialog||owner!==documentId)return;
      preview=null;
      reload.hidden=true;
      const page=state.large?Number(selector.value):0,id=++serial;
      const text=state.large?pages.get(page):serialized();
      if(text===undefined){panel.textContent='此区段不可用。';return}
      pending={id,page,text,timer:setTimeout(()=>box.previewed({
        documentId:owner,id,message:'读取超时，请重试。'
      }),20000)};
      compare.disabled=selector.disabled=true;
      panel.textContent='正在读取磁盘文稿…';
      try{send('previewDisk',{id,page})}
      catch{box.previewed({documentId:owner,id,message:'读取失败，请重试。'})}
    }
    compare.onclick=inspect;
    selector.onchange=inspect;
    box.previewed=info=>{
      if(!pending||!box.open||owner!==documentId||info.documentId!==owner||pending.id!==info.id)return;
      clearTimeout(pending.timer);
      let {text,page}=pending;
      pending=null;
      compare.disabled=selector.disabled=false;
      if(info.message||info.page!==page||typeof info.text!=='string'){
        panel.textContent=info.message||'读取失败，请重新检查磁盘文稿。';
        return;
      }
      // A normal document can be replaced by a much larger one. Match
      // precisely the same UTF-8 and CRLF-safe nominal page on our side.
      if(!state.large&&info.fragment){
        const bytes=new TextEncoder().encode(text);
        let end=Math.min(PAGE,bytes.length);
        if(bytes[end]===10&&bytes[end-1]===13)end--;
        while((bytes[end]&192)===128)end--;
        text=new TextDecoder('utf-8',{ignoreBOM:true}).decode(bytes.subarray(0,end));
      }
      box.classList.add('comparing');
      compare.textContent='重新对照';
      showDiskDifferences(panel,text,info);
      preview=info.id;
      reload.hidden=false;
    };
    get('#disk-copy').hidden=state.large;
    get('#disk-copy').onclick=()=>{
      if(!ready()||!box.open||dialog!==box||state.large)return;
      box.close();
      saveFile(true);
    };
    get('#disk-keep').onclick=()=>{flushDraft();box.close()};
    get('header button').onclick=()=>box.close();
    box.onclose=()=>{
      clearTimeout(pending?.timer);
      box.remove();
      if(dialog===box){
        dialog=null;
        if(box.recheck&&owner===documentId)schedule(400);
      }
    };
    document.body.append(box);
    box.showModal();
    get('#disk-keep').focus();
  }
  hooks.start.push(()=>{
    if(!desktop)return;
    warning=document.createElement('button');
    warning.id='disk-warning';
    warning.hidden=true;
    warning.setAttribute('aria-haspopup','dialog');
    warning.setAttribute('aria-live','polite');
    warning.onclick=review;
    document.body.append(warning);
    paper.addEventListener('compositionend',()=>{
      if(!deferDraft||!change||!ready())return;
      deferDraft=false;
      flushDraft();
    });
    resetHooks.push(()=>{
      clear();
      bound=!fileInfo.recovered&&!fileInfo.imported&&Number.isSafeInteger(fileInfo.size);
      schedule();
    });
    const resume=()=>{
      if(bound&&dirty&&visible())returning=true;
      schedule(400);
    };
    document.addEventListener('visibilitychange',resume);
    window.addEventListener('focus',resume);
    window.addEventListener('blur',()=>clearTimeout(timer));
  });
  return {check,receive,review,saved,relocated,bound:()=>bound,conflict:()=>!!change};
})();
