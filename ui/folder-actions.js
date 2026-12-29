function folderActions(catalog,tree,refresh){
  let seq=0,pending=null,last=null;
  catalog.clearMoves=()=>{last=null};
  catalog.created=info=>{
    if(pending?.id!==info.id)return;
    const {resolve}=pending;pending=null;resolve(info);
  };
  if(desktop)catalog.offerLinkedFile=(item,path,name,valid)=>menu(item,path,null,{name,valid});
  function menu(item=catalog.root(),path='',target,linked){
    const root=catalog.root();
    if(!root||!item||pending||pendingSave!==null||pageBusy||switching||document.querySelector('dialog[open]'))return;
    const directory=item===root||item.folder;
    const windows=root.trash==='windows',bin=windows?'回收站':'废纸篓';
    const canTrash=['macos','linux'].includes(root.trash)||(windows&&!directory);
    const box=document.createElement('dialog');
    box.id='folder-actions';
    box.setAttribute('aria-labelledby','entry-label');
    const heading=document.createElement('strong');
    heading.id='entry-label';heading.textContent=path||item.name;
    box.onclose=()=>box.remove();
    box.append(heading);
    const option=(label,exec)=>{
      const btn=document.createElement('button');btn.type='button';btn.textContent=label;
      btn.onclick=exec;box.append(btn);return btn;
    };
    const close=()=>box.close();
    const locate=()=>{
      let parent=root;
      for(const part of path.split('/').slice(0,-1)){
        parent=parent?.entries?.find(x=>x.name===part&&x.folder);
      }
      return parent?.entries?.includes(item)?parent:null;
    };
    function move(){
      const before=locate();
      if(!before){close();notify('请刷新目录后重试');return}
      const destinations=moveDestinations(root,item,before);
      if(!destinations.length){close();notify('请先展开其他目标目录');return}
      box.replaceChildren(heading);
      const field=document.createElement('label');field.textContent='移动到已列出的文件夹';
      const list=document.createElement('select');
      list.id='entry-destination';
      for(const [i,d] of destinations.entries())list.add(new Option(d.path,String(i)));
      const selected=destinations.findIndex(d=>d.folder===target);
      if(target&&selected===-1){close();notify('请选择不同的目录');return}
      list.selectedIndex=Math.max(0,selected);field.append(list);
      const note=document.createElement('small');note.setAttribute('role','status');
      note.textContent='移动后可核对本文的直接链接，其他文稿和图片路径请另行检查。';
      box.append(field,note);
      const cancel=option('取消',close),go=option('移动',submit);
      go.id='entry-submit';list.focus();
      box.oncancel=e=>{if(list.disabled)e.preventDefault()};
      async function submit(){
        const {folder,ancestors}=destinations[list.selectedIndex];
        if(pending||pageBusy||switching||pendingSave!==null||list.disabled)return;
        list.disabled=cancel.disabled=go.disabled=true;
        const fail=text=>{
          note.textContent=text;list.disabled=cancel.disabled=go.disabled=false;
        };
        note.textContent='正在检查目标目录…';
        const entries=await catalog.children(folder);
        if(!entries||root!==catalog.root())return fail('目标不可用，请刷新目录');
        if(entries.some(e=>e.name===item.name))return fail('名称已存在，请换一个文件夹');
        const review=workspaceReferencePlan(catalog,item);
        const info=await relocate(item,item.name,folder);
        if(!info.entry)return fail(info.message||'无法移动');
        close();
        if(root!==catalog.root())return;
        last=info.undo?{root,item,before,after:folder,name:item.name,token:info.undo,operation:'移动'}:null;
        before.entries=before.entries.filter(entry=>entry!==item);
        entries.push(item);
        for(const d of ancestors)d.expanded=true;
        if(info.activeName)catalog.relocate(info.activeName);
        refresh(item);notify('已移动 '+item.name);review?.();
      }
    }
    function form(action){
      const rename=action==='rename';
      const folder=action==='folder'||(rename&&item.folder),duplicate=action==='duplicate';
      box.replaceChildren(heading);
      const label=document.createElement('label');
      label.textContent=rename?'新名称，改名后可核对本文的直接链接':folder?'新建文件夹':duplicate?'复制磁盘上的文稿，不含未保存的编辑':'新建文稿';
      const input=document.createElement('input');input.id='entry-name';
      const stem=rename?(folder?item.name:item.name.replace(/\.[^.]+$/,'')):duplicate?item.name.replace(/\.[^.]+$/,'')+' 副本':'未命名';
      input.value=stem+(folder?'':(duplicate||rename)?item.name.slice(item.name.lastIndexOf('.')):'.md');
      if(linked){
        label.textContent='没有找到链接指向的文稿。创建后会尝试打开，取消切换仍会保留新文件。';
        input.value=linked.name;input.readOnly=true;
      }
      input.spellcheck=false;input.autocomplete='off';label.append(input);
      const message=document.createElement('small');message.setAttribute('role','status');
      box.append(label,message);
      const cancel=option('取消',close);
      const submit=option(linked?'创建并打开':rename?'重命名':duplicate?'复制':'创建',save);
      submit.id='entry-submit';
      input.onkeydown=event=>{
        if(event.key==='Enter'&&!event.isComposing&&event.keyCode!==229){event.preventDefault();save()}
      };
      box.oncancel=e=>{if(input.disabled)e.preventDefault()};
      if(linked)cancel.focus();
      else{input.focus();input.setSelectionRange(0,stem.length)}
      async function save(){
        if(input.disabled||pending)return;
        let name=linked?.name??input.value.trim();
        if(!name){message.textContent='请输入名称';return}
        if(!folder&&!name.includes('.'))name+=rename?item.name.slice(item.name.lastIndexOf('.')):'.md';
        if(rename&&name===item.name){close();return}
        input.disabled=cancel.disabled=submit.disabled=true;
        const fail=text=>{
          input.disabled=cancel.disabled=submit.disabled=false;message.textContent=text;input.focus();
        };
        message.textContent=rename?'正在重命名…':duplicate?'正在复制…':'正在创建…';
        const parent=duplicate||rename?locate():item;
        if(!parent||!await catalog.children(parent)||root!==catalog.root())return fail('请刷新目录再试');
        if(linked&&(!linked.valid()||!box.open||pendingSave!==null))return fail('文稿状态已改变，请重新打开链接');
        const review=rename?workspaceReferencePlan(catalog,item):null;
        const id=++seq;
        const info=await new Promise(resolve=>{
          pending={id,resolve};
          if(rename)send('relocateEntry',{id,key:item.key,name});
          else try{send('createEntry',{id,key:item.key,action,name})}
          catch{pending=null;resolve({message:'请求未发送，请重试'})}
        });
        if(!info.entry)return fail(info.message||'操作未完成');
        close();
        if(root!==catalog.root())return;
        last=rename&&info.undo?{root,item,before:parent,after:parent,name:item.name,token:info.undo,operation:'重命名'}:null;
        const entry=rename?Object.assign(item,info.entry):info.entry;
        if(!rename&&info.createdUndo&&root.trash&&(!entry.folder||root.trash!=='windows')){
          last={root,item:entry,before:parent,token:info.createdUndo,created:true,operation:duplicate?'复制':'新建'};
        }
        if(info.activeName)catalog.relocate(info.activeName);
        if(!parent.entries.some(e=>e.key===entry.key))parent.entries.push(entry);
        parent.expanded=true;
        refresh(entry);
        review?.();
        if(linked&&linked.valid()&&entry.name.normalize()===name.normalize()){
          void catalog.open(entry);
        }
        notify((rename?'已重命名为 ':duplicate?'已复制为 ':'已创建 ')+entry.name);
      }
    }
    if(linked){
      document.body.append(box);box.showModal();form('file');return true;
    }
    if(desktop){
      if(last?.root===root){
        const change=last;
        const undo=option('撤销'+change.operation+'「'+change.item.name+'」',async()=>{
          if(pending||pageBusy||switching||pendingSave!==null)return;
          const {before,after,name,item:entry,token}=change;
          const controls=box.querySelectorAll('button');
          controls.forEach(btn=>btn.disabled=true);
          box.oncancel=e=>e.preventDefault();
          const review=change.created||change.trash?null:workspaceReferencePlan(catalog,entry);
          const info=change.created?await trash(entry,undefined,token):
            change.trash?await trash(entry,token):await relocate(entry,name,before,token);
          controls.forEach(btn=>btn.disabled=false);
          box.oncancel=null;
          if(info.cancelled){close();return}
          if(change.created&&info.trashed){
            close();
            if(catalog.root()!==root)return;
            before.entries=before.entries.filter(e=>e.key!==entry.key);
            last=info.undo?{root,item:entry,before,token:info.undo,
              operation:'移入'+bin,trash:true}:null;
            refresh(before);
            notify('已撤销'+change.operation+(root.trash==='windows'?'，文件已移入回收站':'，项目已移入废纸篓'));
            return;
          }
          if(!info.entry){
            let note=box.querySelector('small');
            if(!note){note=document.createElement('small');note.setAttribute('role','status');box.append(note)}
            note.textContent=info.message||'无法撤销，项目可能已变化';
            return;
          }
          close();
          if(catalog.root()!==root)return;
          last=null;
          if(change.trash){
            // The old key and all of its descendants were revoked. Reload
            // a restored directory lazily from the newly issued identity.
            before.entries=before.entries.filter(e=>e.key!==info.entry.key);
            before.entries.push(info.entry);
            before.expanded=true;
            refresh(info.entry);notify('已从'+bin+'恢复 '+info.entry.name);return;
          }
          if(before!==after){
            after.entries=after.entries.filter(child=>child!==entry);
            before.entries.push(entry);
          }
          Object.assign(entry,info.entry);
          before.expanded=true;
          if(info.activeName)catalog.relocate(info.activeName);
          refresh(entry);notify('已撤销'+change.operation);review?.();
        });
        undo.id='entry-undo';
        if(change.created)undo.title='确认后仅将未改动的'+(windows?'文稿':'文稿或空文件夹')+'移到系统'+bin;
      }
      const reveal=/Mac/.test(navigator.platform)?'在 Finder 中显示':/Win/.test(navigator.platform)?'在文件资源管理器中显示':'在文件管理器中显示';
      option(reveal,()=>{close();if(root===catalog.root())send('revealEntry',{key:item.key})}).id='entry-reveal';
      option('复制完整路径…',()=>{
        const id=++seq;
        const message=document.createElement('small');
        message.textContent='正在检查项目…';message.setAttribute('role','status');
        box.replaceChildren(heading,message);
        option('取消',close).focus();
        const reply=info=>{
          if(info.id!==id||!box.open)return;
          catalog.located=null;
          if(!info.path||catalog.root()!==root){
            message.textContent=info.message||'目录已变化，请重新选择';return;
          }
          message.textContent=info.path;
          option('复制',()=>{
            if(catalog.root()===root)copyAs('markdown',info.path);
            close();
          }).focus();
        };
        catalog.located=reply;
        box.addEventListener('close',()=>{if(catalog.located===reply)catalog.located=null},{once:true});
        send('entryPath',{id,key:item.key});
      });
      if(path){option('重命名…',()=>form('rename'));option('移动到…',move)}
      if(path&&canTrash){
        const remove=option('移入'+bin+'…',async()=>{
          if(pending||pageBusy||switching||pendingSave!==null)return;
          const before=locate();
          if(!before||root!==catalog.root()){close();notify('目录已变化，请刷新后重试');return}
          const controls=box.querySelectorAll('button');
          controls.forEach(btn=>btn.disabled=true);
          box.oncancel=e=>e.preventDefault();
          const info=await trash(item);
          controls.forEach(btn=>btn.disabled=false);
          box.oncancel=null;
          if(info.cancelled){close();return}
          if(!info.trashed){
            let note=box.querySelector('small');
            if(!note){note=document.createElement('small');note.setAttribute('role','status');box.append(note)}
            note.textContent=info.message||'移入'+bin+'失败，请刷新后重试';return;
          }
          close();
          if(root!==catalog.root())return;
          before.entries=before.entries.filter(e=>e!==item);
          last=info.undo?{root,item,before,token:info.undo,
            operation:'移入'+bin,trash:true}:null;
          refresh(before);
          notify(last?'已移入'+bin+'，可从文件夹菜单撤销':
            windows?'已移入回收站，请在 Windows 回收站中恢复':'已移入废纸篓，请在系统废纸篓中恢复');
        });
        remove.id='entry-trash';
      }
      if(directory){
        option('新建文稿…',()=>form('file'));
        option('新建文件夹…',()=>form('folder'));
      }else{
        if(catalog.openTab){
          const tab=option('在新标签页打开',()=>{
            close();
            if(root!==catalog.root()||!locate())return notify('目录已变化，请刷新后重试');
            catalog.openTab(item);
          });
          tab.title='按住 ⌥ 点按文稿，或按 ⌥ Enter';
          tab.setAttribute('aria-keyshortcuts','Alt+Enter');
        }
        option('在新窗口打开',()=>{close();independentWindow(item)});
        option('复制磁盘副本…',()=>form('duplicate'));
      }
    }
    if(path&&!directory&&!state.readOnly)option('在正文插入链接',()=>{close();catalog.insertLink(item,path)});
    if(path)option('复制相对路径',()=>{copyAs('markdown',path);close()});
    option('取消',close);
    document.body.append(box);box.showModal();if(target)move();
  }
  function relocate(item,name,destination,undo){
    const id=++seq;
    return new Promise(resolve=>{
      pending={id,resolve};
      send('relocateEntry',{id,key:item.key,name,destination:destination.key,undo});
    });
  }
  function trash(item,undo,created){
    const id=++seq;
    return new Promise(resolve=>{
      pending={id,resolve};
      try{send('trashEntry',{id,key:item.key,undo,created})}
      catch{pending=null;resolve({message:'请求未发送，请重试'})}
    });
  }
  if(desktop){
    folderMoveDrag(tree,catalog,menu);
    folderDrop(catalog,tree,()=>!pending,(key,name,payload)=>new Promise(resolve=>{
      const id=++seq;
      pending={id,resolve};
      try{send('createEntry',{id,key,action:'import',name,payload})}
      catch{pending=null;resolve({message:'请求未发送，请重试'})}
    }),(folder,copies)=>{
      last=null;
      for(const entry of copies){
        if(!folder.entries.some(e=>e.key===entry.key))folder.entries.push(entry);
      }
      folder.expanded=true;
      refresh(copies[0]);
    });
  }
  function show(event){
    const node=event.target.closest('button');
    if(!node?.workspaceEntry&&!desktop)return;
    event.preventDefault();menu(node?.workspaceEntry,node?.title);
  }
  tree.addEventListener('contextmenu',show);
  tree.addEventListener('keydown',e=>{
    if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10'))show(e);
  });
  return ()=>menu();
}
