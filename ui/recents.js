const recentDocuments=(()=>{
  const box=document.createElement('dialog');
  box.id='recent-documents';box.setAttribute('aria-label','最近使用');
  box.innerHTML='<div><strong>最近使用</strong><button aria-label="关闭最近使用">×</button></div>'+
    '<section></section><output></output><div><button id="recent-pause">暂停记录</button><button id="recent-clear">清除未固定项</button><button id="recent-all">清除全部</button></div>';
  const list=box.querySelector('section'),note=box.querySelector('output');
  const startup=document.createElement('label');
  startup.textContent='下次启动';
  const launch=document.createElement('select');launch.id='recent-launch';startup.append(launch);
  const mac=document.createElement('label'),track=document.createElement('input');
  track.type='checkbox';track.id='recent-macos';
  mac.append(track,'把此后打开或另存的文稿加入 macOS 最近项目');
  track.onchange=()=>request(track.checked?'macRecentOn':'macRecentOff');
  list.before(startup);
  launch.onchange=()=>{
    const entry=launch.selectedOptions[0].dataset.entry;
    request(entry?'startupFixed':launch.value,entry);
  };
  const pause=box.querySelector('#recent-pause'),clear=box.querySelector('#recent-clear'),all=box.querySelector('#recent-all');
  let paused=false,awaiting=false,confirming='',buttonOpen,picker,nextPicker;
  function setBusy(value){
    awaiting=value;
    list.inert=value;
    track.disabled=value||paused&&!track.checked;
    for(const el of [launch,pause,clear,all,versionsButton,diskButton,quickButton,reopenButton])el.disabled=value;
  }
  function close(){
    if(!box.open)return;
    box.close();box.remove();mac.remove();list.replaceChildren();confirming='';
    buttonOpen.setAttribute('aria-expanded','false');
  }
  function request(action,key){
    if(awaiting)return;
    setBusy(true);
    try{send('recents',{action,key})}
    catch{receive({failed:true})}
  }
  // Every list request replaces the host's opaque keys. Serialize requests
  // from the picker and this panel, including a rapid close and reopen.
  function forPicker(callback){
    if(awaiting){nextPicker=callback;return}
    picker=callback;
    request('list');
  }
  function open(){
    if(!desktop||pageBusy||switching||box.open||(awaiting&&!picker)||document.querySelector('dialog[open]'))return;
    nextPicker=null;
    parentButton.hidden=!diskChanges.bound();
    document.body.append(box);box.showModal();buttonOpen.setAttribute('aria-expanded','true');
    note.textContent='正在读取记录…';
    if(!awaiting)request('list');
  }
  function choose(entry){
    if(pageBusy||switching||awaiting||pendingSave)return;
    close();
    if(entry.folder)workspaceCatalog.recentFolder(entry.key);
    else switchDocument('openRecent',{key:entry.key,folder:false});
  }
  function reopen(){
    if(!desktop||composing||switching||pageBusy||pendingSave||document.querySelector('dialog[open]:not(#recent-documents)'))return;
    if(box.open){
      if(awaiting||reopenButton.disabled)return;
      close();
    }
    switchDocument('reopenClosed');
  }
  function confirmClear(action){
    if(confirming===action){confirming='';request(action);return}
    confirming=action;
    note.textContent=action==='clearAll'?'再次点击「清除全部」将清除记录和固定项，磁盘文件会保留。':'再次点击「清除未固定项」确认，磁盘文件会保留。';
    if(mac.isConnected)note.textContent+=' macOS 最近项目不受影响。';
  }
  function control(parent,label,handler){
    const el=document.createElement('button');
    el.type='button';el.textContent=label;el.onclick=handler;parent.append(el);return el;
  }
  function receive(info){
    setBusy(false);
    const handler=picker,next=nextPicker;
    picker=nextPicker=null;
    handler?.(info);
    if(next&&!box.open){forPicker(next);return}
    if(!box.open)return;
    reopenButton.disabled=!info.canReopen;
    if(info.failed){mac.remove();note.textContent='记录暂时无法读取或已改变，请重新打开';return}
    confirming='';paused=info.paused;
    if(typeof info.macRecent==='boolean'){
      track.checked=info.macRecent;
      track.disabled=paused&&!track.checked;
      list.before(mac);
    }else mac.remove();
    pause.textContent=paused?'恢复记录':'暂停记录';
    launch.replaceChildren(new Option('新建空白文稿','startupBlank'),new Option('打开上次的文件夹','startupFolder'),new Option('恢复上次的文稿和文件夹','startupBoth'));
    for(const entry of info.rows.filter(e=>e.folder)){
      const opt=new Option('指定文件夹 · '+[entry.parent,entry.name].filter(Boolean).join('/'),'dir-'+entry.key);
      opt.dataset.entry=entry.key;
      launch.add(opt);
    }
    const chosen=info.rows.find(e=>e.startup);
    launch.value=chosen?'dir-'+chosen.key:info.startup||'startupBlank';
    launch.disabled=paused;
    list.replaceChildren();
    note.textContent=paused?'已暂停记录和启动恢复，原有记录保留在本机。':'仅在本机记录最近的文稿和文件夹。';
    if(mac.isConnected)note.textContent+=' 清除这里的记录不会清除 macOS 的最近项目。';
    if(!info.rows.length){
      const empty=document.createElement('p');empty.textContent='还没有最近使用的项目';list.append(empty);
    }
    all.disabled=!info.rows.length;
    clear.disabled=!info.rows.some(e=>!e.pinned);
    for(const entry of info.rows){
      const row=document.createElement('div');
      const name=control(row,'',()=>choose(entry));name.className='recent-name';
      const title=document.createElement('bdi'),location=document.createElement('small');
      title.textContent=entry.name;
      location.textContent=[entry.pinned?'已固定':entry.folder?'文件夹':'文稿',entry.parent].filter(Boolean).join(' · ');
      name.append(title,location);name.title=entry.name;
      if(entry.folder){
        const pin=control(row,entry.pinned?'取消固定':'固定',()=>request(entry.pinned?'unpin':'pin',entry.key));
        pin.setAttribute('aria-pressed',String(entry.pinned));
      }
      const remove=control(row,'移除',()=>request('remove',entry.key));
      remove.title='从记录中移除，保留本地文件';
      list.append(row);
    }
    list.querySelector('button')?.focus({preventScroll:true});
  }
  pause.onclick=()=>request(paused?'resume':'pause');
  clear.onclick=()=>confirmClear('clear');all.onclick=()=>confirmClear('clearAll');
  box.querySelector('button').onclick=close;
  const versionsButton=control(box.firstElementChild,'本机历史版本…',()=>{close();revisions.open()});
  versionsButton.id='open-versions';
  box.querySelector('strong').after(versionsButton);
  const diskButton=control(box.firstElementChild,'检查外部更改…',()=>{close();diskChanges.check(true)});
  diskButton.id='check-disk';
  versionsButton.after(diskButton);
  const quickButton=control(box.firstElementChild,'快速打开…',()=>{close();workspaceCatalog.quick()});
  quickButton.id='recent-quick';
  versionsButton.before(quickButton);
  const parentButton=control(box,'打开文稿所在目录',()=>{close();workspaceCatalog.documentFolder()});
  parentButton.id='recent-parent';
  startup.after(parentButton);
  const reopenButton=control(box,'重新打开已关闭的文稿',reopen);
  reopenButton.id='recent-reopen';
  reopenButton.title='重新打开已关闭的文稿 · '+(/Mac/.test(navigator.platform)?'⌘⇧T':'Ctrl+Shift+T');
  parentButton.after(reopenButton);
  const windowsButton=control(box,'切换窗口…',()=>{close();editorWindows.open()});
  windowsButton.id='recent-windows';
  reopenButton.after(windowsButton);
  box.oncancel=e=>{e.preventDefault();close()};
  box.onkeydown=e=>{
    if(!['ArrowDown','ArrowUp'].includes(e.key)||e.isComposing)return;
    const items=[...list.querySelectorAll('.recent-name')],n=items.length;
    const i=items.indexOf(document.activeElement);
    e.preventDefault();
    items[(i+n+(e.key==='ArrowDown'?1:-1))%n]?.focus();
  };
  hooks.start.push(()=>{
    if(!desktop)return;
    hooks.key.unshift((e,key,mod)=>{
      if(!mod||!e.shiftKey||e.altKey||key!=='t')return false;
      e.preventDefault();
      if(!e.repeat&&!e.isComposing)reopen();
      return true;
    });
    buttonOpen=button('#files','⌄','最近使用的文稿和文件夹',open,'recent-open');
    buttonOpen.setAttribute('aria-label','最近使用');buttonOpen.setAttribute('aria-haspopup','dialog');
    buttonOpen.setAttribute('aria-expanded','false');$('#open').after(buttonOpen);
    hooks.status.push(()=>{buttonOpen.disabled=pageBusy});
    resetHooks.push(close);
  });
  return {open,receive,forPicker,choose,reopen};
})();
