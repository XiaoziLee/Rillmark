// Accept native File objects only on an explicit tree directory, never a
// pathname provided by drag data or an arbitrary drop on the current draft.
function folderDrop(catalog,tree,canStart,write,created){
  const panel=$('#workspace-panel'),title=$('#workspace-name');
  const supported=/\.(?:md|markdown|mdown|mkd|txt|mdwn|mkdn|mkdown)$/i;
  const allowed=()=>canStart()&&!tree.inert&&!panel.hidden&&!pageBusy&&!switching&&
    !composing&&!state.readOnly&&pendingSave===null&&!streamInput.pending;
  const external=e=>Array.from(e.dataTransfer?.types||[]).includes('Files');
  let over;
  function mark(node){
    if(over!==node){
      over?.classList.remove('copy-target');
      over=node;over?.classList.add('copy-target');
    }
  }
  function target(e){
    if(!allowed()||!catalog.root()||$('dialog[open]'))return;
    const node=e.target.closest('.workspace-folder,#workspace-name');
    if(!node||node!==title&&!node.workspaceEntry?.folder)return;
    // Do not let the sender infer a move and erase the source.
    if(!['all','uninitialized','copy','copyLink','copyMove'].includes(e.dataTransfer.effectAllowed))return;
    return node;
  }
  panel.addEventListener('dragover',e=>{
    if(!external(e))return;
    e.preventDefault();e.stopPropagation();
    mark(target(e));
    e.dataTransfer.dropEffect=over?'copy':'none';
  },true);
  panel.addEventListener('dragleave',e=>{
    if(!panel.contains(e.relatedTarget))mark(null);
  },true);
  window.addEventListener('blur',()=>mark(null));
  resetHooks.push(()=>mark(null));
  panel.addEventListener('drop',e=>{
    if(!external(e))return;
    e.preventDefault();e.stopPropagation();mark(null);
    const node=target(e);
    e.dataTransfer.dropEffect=node?'copy':'none';
    if(!node)return;
    const list=e.dataTransfer.files;
    if(!list.length||list.length>16)return notify('一次最多拖入 16 份 Markdown 或 TXT 文稿');
    const files=Array.from(list);
    if(files.some(file=>!supported.test(file.name)||file.name.trim()!==file.name||
        file.name.startsWith('.')||/[\\/:*?"<>|\p{Cc}]/u.test(file.name)||
        new TextEncoder().encode(file.name).length>240))
      return notify('请拖入名称有效的 Markdown 或 TXT 文稿');
    if(files.reduce((n,file)=>n+file.size,0)>8*1024*1024)return notify('拖入的文稿合计最大为 8 MiB');
    if(Array.from(e.dataTransfer.items||[]).some(item=>item.webkitGetAsEntry?.()?.isDirectory))
      return notify('请拖入文稿，暂不复制整个文件夹');
    confirmCopy(files,node);
  },true);

  async function read(file){
    const bytes=new Uint8Array(await file.arrayBuffer());
    if(bytes.length!==file.size)return {error:'文件未读完整，未复制'};
    try{
      if(bytes.includes(0))throw Error();
      new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    }catch{return {error:'请选择 UTF-8 纯文本文稿'}}
    let data='';
    // Each non-final chunk is a multiple of three, so only the final
    // chunk has base64 padding. Limit spread and transient allocations.
    for(let i=0;i<bytes.length;i+=24576){
      data+=btoa(String.fromCharCode(...bytes.subarray(i,i+24576)));
    }
    return {payload:{size:bytes.length,data}};
  }

  function confirmCopy(files,node){
    const root=catalog.root(),owner=documentId;
    const folder=node===title?root:node.workspaceEntry;
    const key=folder.key;
    const path=root.name+(node===title?'':'/'+node.title);
    const box=document.createElement('dialog');
    box.id='folder-drop';
    box.setAttribute('aria-label','复制文稿到工作区');
    box.innerHTML='<strong>复制文稿到工作区？</strong><bdi></bdi><p></p><ol></ol>'+
      '<small role="status"></small><div><button autofocus>取消</button><button>创建副本</button></div>';
    const [cancel,submit]=box.querySelectorAll('button'),note=box.querySelector('small');
    const batch=files.length>1;
    box.querySelector('bdi').textContent=batch?path:path+'/'+files[0].name;
    const size=files.reduce((n,file)=>n+file.size,0);
    box.querySelector('p').textContent=(batch?files.length+' 份，合计 ':'')+size.toLocaleString()+
      ' 字节 · 确认后读取 UTF-8 文稿。保留原件，不覆盖同名项目，不复制关联图片。'+
      (batch?'逐份复制，遇到同名或读取失败时跳过。停止后保留已创建的副本。':'');
    const list=box.querySelector('ol');
    list.hidden=!batch;
    const rows=files.map(file=>{
      if(!batch)return ()=>{};
      const row=document.createElement('li'),name=document.createElement('bdi'),label=document.createElement('span');
      name.textContent=file.name;
      row.append(name,label);list.append(row);
      label.textContent='待复制';
      return message=>label.textContent=message;
    });
    const valid=()=>box.open&&owner===documentId&&catalog.root()===root&&folder.key===key&&
      (node===title||folder===node.workspaceEntry)&&node.isConnected&&allowed();
    let running=false,stop=false;
    box.onclose=()=>box.remove();
    function cancelOrStop(){
      if(!running)return box.close();
      // A request already accepted by the native host cannot be rolled back.
      // Let it finish before reporting the exact number of copies.
      stop=true;
      cancel.disabled=true;note.textContent='正在停止，等待当前操作返回结果…';
    }
    cancel.onclick=cancelOrStop;
    box.oncancel=e=>{if(running){e.preventDefault();cancelOrStop()}};
    const fail=reason=>{
      running=false;note.textContent=reason;
      cancel.disabled=false;cancel.textContent='关闭';
      cancel.focus();
    };
    submit.onclick=async()=>{
      if(submit.disabled)return;
      submit.disabled=true;
      if(!valid())return fail('目标或文稿状态已变化，请重新拖入');
      note.textContent='正在检查目标目录…';
      let entries;
      try{entries=await catalog.children(folder)}catch{}
      if(!box.open)return;
      if(!entries||!valid())return fail('目标目录已变化，请刷新后重试');
      const names=new Set(entries.map(entry=>entry.name.normalize()));
      const copies=[];
      running=true;
      cancel.textContent=batch?'停止后续':'停止';
      let lastError;
      for(const [i,file] of files.entries()){
        const progress=rows[i];
        const skipped=reason=>{lastError=reason;progress(reason)};
        const interrupted=()=>{
          if(!stop&&valid())return false;
          skipped(stop?'已停止':'文稿或目标已变化，请重新拖入');
          return true;
        };
        if(interrupted())break;
        if(names.has(file.name.normalize())){
          skipped('名称已存在，未复制');
          continue;
        }
        const number=batch?(i+1)+' / '+files.length+' · ':'';
        note.textContent=number+'正在读取文稿…';
        try{
          const {error,payload}=await read(file);
          if(interrupted())break;
          if(error){skipped(error);continue}
          note.textContent=number+'正在创建副本…';
          cancel.disabled=i===files.length-1;
          const info=await write(key,file.name,payload);
          if(!info.entry){skipped(info.message||'复制未完成，请检查目标目录');continue}
          copies.push(info.entry);
          names.add(file.name.normalize());
          progress('已复制');
        }catch{skipped('无法完成复制，请检查文稿和目标目录')}
      }
      running=false;
      if(copies.length&&root===catalog.root())created(folder,copies);
      if(copies.length===files.length){
        box.close();
        notify(batch?'已创建 '+copies.length+' 份副本':'已创建副本 '+files[0].name);
        return;
      }
      for(const label of list.querySelectorAll('span')){
        if(label.textContent==='待复制')label.textContent='未复制';
      }
      fail(batch?(stop?'已停止，':'')+'已复制 '+copies.length+' 份，未复制 '+(files.length-copies.length)+' 份。':lastError);
    };
    document.body.append(box);box.showModal();
  }
}
