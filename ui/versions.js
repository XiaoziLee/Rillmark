// Revisions are snapshots of the last successful disk save. Reading a
// revision never writes a file. Restore uses the ordinary text undo log.
const revisions=(()=>{
  let serial=0,dialog;
  const available=()=>desktop&&documentId&&!switching&&!pageBusy&&!composing&&!pendingSave&&
    !streamInput.pending&&!streamInput.recovering&&!fileInfo.recovered&&!fileInfo.imported;
  function open(){
    if(!desktop||dialog||document.querySelector('dialog[open]'))return;
    if(!available())return notify('请先将文稿保存到本机，并等待当前操作完成');
    const box=document.createElement('dialog');box.id='versions';
    box.setAttribute('aria-label','本机历史版本');
    box.innerHTML='<header><strong>本机历史版本</strong><button aria-label="关闭历史版本">×</button></header>'+
      '<p></p><div><button id="version-save">保留上次保存的内容</button><button id="version-enable">每次保存时记录</button><button id="version-retry" hidden>重新读取</button></div>'+
      '<small>开启记录后，每次保存都会自动保留整个文件的明文副本，占用本机磁盘空间。每篇最多 12 份，全部文稿共 64 份。切换文稿或更改路径后需重新开启。</small>'+
      '<section><nav aria-label="历史版本列表"></nav><pre tabindex="0" aria-label="所选版本的 Markdown 原文"></pre></section>'+
      '<div id="version-detail" aria-live="polite"></div><output></output>'+
      '<footer><button id="version-clear">清除此路径的历史</button><div>'+
      '<button id="version-restore">恢复到编辑区</button><button id="version-copy" title="选择新文件，保留原始字节和换行，不覆盖已有文件">另存完整副本…</button></div></footer>';
    dialog=box;
    const id=documentId,owner=fileInfo;
    const get=key=>box.querySelector(key);
    get('p').textContent=state.name;
    const list=get('nav'),preview=get('pre'),note=get('output'),detail=get('#version-detail');
    const take=get('#version-save'),track=get('#version-enable'),clear=get('#version-clear'),restore=get('#version-restore');
    const retry=get('#version-retry'),copy=get('#version-copy');
    let pending,selected,chosen=null,enabled=false,clearing=false,timer;
    const current=()=>dialog===box&&box.open&&id===documentId&&fileInfo===owner&&available();
    const canRestore=()=>!state.large&&!state.readOnly&&chosen!==null&&chosen!==state.text;
    const close=editorDismissal(box,get('header button'),active?.field,()=>{
      clearTimeout(timer);pending=null;
      if(dialog===box)dialog=null;
    });
    function busy(wait){
      box.setAttribute('aria-busy',String(wait));
      list.inert=wait;
      take.disabled=track.disabled=wait||!retry.hidden;
      clear.disabled=wait||!list.children.length;
      restore.disabled=wait||!canRestore();
      copy.disabled=wait||!selected;
    }
    function request(action,entry){
      if(!current())return close();
      if(pending)return;
      const job=pending={id:++serial,action,entry};
      clearing=false;retry.hidden=true;busy(true);
      const copying=action==='copy',background=copying||action==='record'||action==='enable';
      if(copying){
        note.textContent='请选择新文件，副本会保留原始字节，不覆盖已有文件。';
      }else{
        chosen=null;selected=null;
        detail.textContent='';preview.textContent='';
        note.textContent=background?'正在保留磁盘上的完整版本…':'正在读取本机版本…';
      }
      timer=setTimeout(()=>{
        if(pending!==job)return;
        if(background)note.textContent='仍在后台处理完整文件，请稍候…';
        else box.receive({id:job.id,message:'读取超时，请重试'});
      },10000);
      try{send('versions',{id:job.id,action,revision:entry?.id})}
      catch{box.receive({id:job.id,message:'无法发送请求，请重试'})}
    }
    box.receive=info=>{
      const job=pending;
      if(!job||info.id!==job.id||(info.documentId!==undefined&&info.documentId!==id))return;
      if(!current())return close();
      // Native failures can have just a request id. Never accept a successful
      // read or copy for another revision, even if the request id matches.
      if((!info.message||info.revision!==undefined)&&info.revision!==job.entry?.id)return;
      if(!info.message&&job.action==='copy'){
        const copied=info.copied===true,cancelled=info.cancelled===true;
        if(copied===cancelled)return;
      }
      if(!info.message&&!job.entry&&!Array.isArray(info.rows))return;
      clearTimeout(timer);pending=null;
      if(info.message){
        note.textContent=info.message;
        retry.hidden=job.action!=='list';busy(false);
        return;
      }
      if(job.action==='copy'){
        note.textContent=info.cancelled===true?'已取消另存，可重新选择位置。':
          info.directoryWarning?'已写入副本，但未能同步目录。请保留原件并检查副本。':
          '已另存完整副本，当前文稿未变。';
        busy(false);return;
      }
      if(job.action==='read'){
        if(typeof info.text!=='string'){
          note.textContent='无法读取版本，请重新选择。';busy(false);return;
        }
        // Compare the raw UTF-8 length, including BOM and CRLF, before
        // normalising for display. A window into either file is never editable.
        selected=job.entry;
        const size=selected.size;
        const partial=info.partial===true||size>LIMIT||info.size>LIMIT;
        const complete=info.partial===false&&info.size===size&&size<=LIMIT&&
          new TextEncoder().encode(info.text).length===size;
        const text=info.text.replace(/^\ufeff/,'').replace(/\r\n?/g,'\n');
        if(complete&&!state.large)chosen=text;
        preview.textContent=text;
        preview.scrollTop=0;
        detail.textContent=partial?'仅预览开头最多 64 KiB，完整版本共 '+size+' 字节。':
          !complete?'无法确认版本完整，已禁止恢复。':
          state.large?'当前为长文稿，不能将历史版本写入局部编辑区。':
          chosen===state.text?'与当前正文相同。':state.readOnly?'当前文稿为只读。':
          '恢复会替换全文和未保存的改动，沿用当前文稿的换行格式与编码。可撤销，已开启的定时保存仍生效。';
        note.textContent='';
        busy(false);return;
      }
      list.replaceChildren();
      enabled=!!info.enabled;
      track.textContent=enabled?'停止保存时记录':'每次保存时记录';
      track.setAttribute('aria-pressed',String(enabled));
      for(const entry of info.rows){
        const row=document.createElement('button');
        row.textContent=new Date(entry.at).toLocaleString('zh-CN',{hour12:false})+' · '+entry.size+' 字节';
        row.onclick=()=>{
          for(const button of list.children)button.setAttribute('aria-current',String(row===button));
          request('read',entry);
        };
        list.append(row);
      }
      note.textContent=info.rows.length?'选择一条记录查看原文。':'还没有版本。只记录成功保存的内容。';
      busy(false);
    };
    box.closeRevisions=close;
    retry.onclick=()=>request('list');
    take.onclick=()=>request('record');
    track.onclick=()=>request(enabled?'disable':'enable');
    // Copy the immutable native snapshot, never the display text.
    copy.onclick=()=>{if(selected)request('copy',selected)};
    clear.onclick=()=>{
      if(clearing)return request('clear');
      clearing=true;
      note.textContent='再次点击清除全部历史版本并停止记录。正文和磁盘文稿会保留。';
    };
    restore.onclick=()=>{
      if(!current()||pending||!canRestore())return;
      const before=state.text;
      close();replaceRange(0,before.length,chosen);state.caret=0;
      draw(state.raw||!chosen?0:null);
      notify('已恢复到编辑区，可撤销');
    };
    document.body.append(box);box.showModal();get('header button').focus();request('list');
  }
  hooks.start.push(()=>resetHooks.push(()=>dialog?.closeRevisions()));
  return {open,receive:info=>dialog?.receive(info)};
})();
