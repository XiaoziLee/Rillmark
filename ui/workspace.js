// Building the tree uses names only. A file's bytes are read on demand,
// even for files large enough to require continuous streaming.
let workspaceReply,workspaceCatalog;
hooks.start.push(() => {
  const narrow = matchMedia('(max-width:760px)');
  const pageSize = 200;
  let root, previous, opening = false, limit = pageSize;
  let waiting, currentKey, currentName;
  let filtered = new WeakMap();
  const trigger = button('#files', '', '文件夹', toggle, 'workspace');
  $('#files').prepend(trigger);
  trigger.setAttribute('aria-label', trigger.title);
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-controls', 'workspace-panel');

  function icon(path) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 20 20');
    svg.setAttribute('aria-hidden', 'true');
    const stroke = document.createElementNS(svg.namespaceURI, 'path');
    stroke.setAttribute('d', path);
    svg.append(stroke);
    return svg;
  }
  const folderIcon = 'M2 5a1.5 1.5 0 0 1 1.5-1.5H8L10 6h6.5A1.5 1.5 0 0 1 18 7.5v7a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z';
  trigger.append(icon(folderIcon));
  const panel = document.createElement('aside');
  panel.id = 'workspace-panel';
  panel.hidden = true;
  panel.setAttribute('aria-label', '文件夹');
  document.body.append(panel);
  const title = document.createElement('strong');
  title.id = 'workspace-name';
  const bar = document.createElement('div');
  bar.id = 'workspace-bar';
  bar.append(title);
  panel.append(bar);
  function action(id, label, path, handler) {
    const control = button('#workspace-bar', '', label, handler, id);
    control.setAttribute('aria-label', label);
    control.append(icon(path));
    return control;
  }
  const choose = action('workspace-choose','选择文件夹',folderIcon + ' M7 11h6m-3-3v6',pick);
  let pendingList=null;
  let afterOpen=null;
  const catalog={
    root:()=>root,
    afterHeading:()=>{if(narrow.matches)hide(false)},
    choose:()=>panel.hidden?toggle():pick(),
    relocate:(name,key=currentKey)=>{
      currentKey=key;
      currentName=state.name=name;
      fileInfo={...fileInfo,name,entryKey:key};
      diskChanges.relocated();
      imageView.rebind();
      if(imageHost.active)imageHost.disable();
      if(root)render();
      status();
    },
    current:item=>!item.other&&!item.picture&&(desktop?currentKey===item.key:browserFile===item.file),
    open:async (item,then)=>{
      if(item.other||item.picture)return;
      const parent=root;
      if(pendingList)await pendingList;
      if(root!==parent||opening||switching||pageBusy||pendingSave!==null||waiting)return;
      if(then&&catalog.current(item)){then();return}
      afterOpen=then?{item,then}:null;
      await select(item);
      if(!desktop||!switching)afterOpen=null;
    },
    children:async item=>{
      if(pendingList)await pendingList;
      if(item.entries)return item.entries;
      if(!desktop||waiting||pageBusy)return null;
      pendingList=new Promise(resolve=>{waiting={item,resolve}});
      lock();send('listFolder',{key:item.key});
      const result=await pendingList;
      pendingList=null;return result;
    }
  };
  workspaceCatalog=catalog;
  if(desktop&&/Mac/.test(navigator.platform))catalog.openTab=item=>{
    if(!item?.key||item.folder||waiting||opening||switching||pageBusy||pendingSave||composing)return;
    // Only the live workspace key crosses IPC. The new editor revalidates
    // the file and receives neither the parent tree nor the current draft.
    send('newWindow',{key:item.key,tab:true});
  };
  const quick=quickPicker(catalog);
  const content=workspaceSearch(catalog);
  catalog.pick=async()=>{
    const owner=documentId;
    if(pendingList)await pendingList;
    if(owner!==documentId||waiting||opening||switching||pageBusy||pendingSave)return;
    if(panel.hidden){const hadRoot=!!root;toggle();if(!hadRoot)return}
    pick();
  };
  catalog.openingFolder=()=>{
    waiting?.resolve?.(null);afterOpen=null;
    if(panel.hidden)toggle(true);
    waiting={choosing:true};lock();
    message.textContent='正在打开文件夹…';
  };
  async function requestFolder(op,data,label){
    const owner=documentId;
    if(pendingList)await pendingList;
    if(!desktop||owner!==documentId||waiting||opening||switching||pageBusy||pendingSave)return;
    if(panel.hidden)toggle(true);
    waiting={choosing:true,visibility:op==='folderVisibility'};lock();
    message.textContent=label;
    send(op,data);
  }
  catalog.recentFolder=key=>requestFolder('openRecent',{key,folder:true},'正在打开最近的文件夹…');
  catalog.documentFolder=()=>requestFolder('documentFolder',{},'正在打开文稿所在目录…');
  catalog.quick=quick.open;
  catalog.search=content.open;
  const findFile=action('workspace-quick',quick.label,'M14 8.5a5.5 5.5 0 1 1-11 0a5.5 5.5 0 0 1 11 0M13 13l5 5',quick.open);
  const findText=action('workspace-search','搜索文件夹内容 (⌘⇧F)','M2 4h15M2 9h5M2 14h5M16 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0M15 15l3.5 3.5',content.open);
  const refresh = action('workspace-refresh',desktop ? '刷新根目录' : '重新选择文件夹以刷新',
    'M16.5 8a6.8 6.8 0 1 0-.7 6 M16.5 3.5V8H12',() => desktop ? listFolder(root) : pick());
  action('workspace-close','收起文件夹','M5 5l10 10M5 15 15 5',() => hide(true));
  const query = document.createElement('input');
  query.id = 'workspace-filter';
  query.type = 'search';
  query.placeholder = desktop ? '筛选已加载的文件或路径' : '筛选文件或路径';
  query.setAttribute('aria-label',query.placeholder);
  query.autocomplete = 'off';
  query.spellcheck = false;
  const tree = document.createElement('div');
  tree.id = 'workspace-tree';
  const message = document.createElement('div');
  message.id = 'workspace-note';
  message.setAttribute('role', 'status');
  panel.append(query);
  const order=folderSort(panel,refilter);
  panel.append(tree, message);
  const articles=folderList(panel,query,catalog,order,refilter,()=>render());
  const visibility=folderVisibility(order,catalog,showHidden=>{
    if(!root||showHidden===!!root.showHidden){articles.refresh();refilter();return}
    if(!desktop){
      resetTree(webFolder(root.files,showHidden),true);
      if(showHidden&&root&&!Array.from(root.files).some(file=>/(?:^|\/)\./.test(file.webkitRelativePath)))
        notify('浏览器没有提供隐藏项目，只能列出收到的文件');
      return;
    }
    if(waiting||opening||switching||pendingSave||pageBusy){
      articles.refresh();refilter();notify('当前操作尚未结束，请稍后重新设置隐藏文稿');return;
    }
    requestFolder('folderVisibility',{key:root.key,hidden:showHidden},'正在更新文件显示规则…');
  });
  catalog.shown=visibility.shown;
  let unavailable=false;
  function bindCurrent(info){
    if(!Object.hasOwn(info,'activeKey')||(info.activeKey??null)===(currentKey??null))return false;
    currentKey=info.activeKey;
    currentName=state.name;
    fileInfo={...fileInfo,entryKey:currentKey};
    imageView.rebind();
    return true;
  }
  const watch=folderWatch({root:catalog.root,panel,tree,
    paused:()=>opening||waiting||pendingList||articles.busy,
    report(item,ok){
      if(item!==root||unavailable===!ok)return;
      unavailable=!ok;
      render();
    },
    update(item,info){
      const moved=bindCurrent(info);
      if(!mergeFolder(item,info)&&!moved)return;
      if(articles.active)articles.refresh(true);
      else render();
    }});

  connectDocumentLinks(catalog,tree);
  const openActions=folderActions(catalog,tree,entry=>{
    quick.reset();content.reset();query.value='';filtered=new WeakMap();
    articles.refresh();render(entry);
    [...tree.querySelectorAll('button')].find(b=>b.workspaceEntry===entry)?.scrollIntoView({block:'nearest'});
  });
  const add=desktop?action('workspace-add','新建文稿或文件夹','M10 3v14M3 10h14',openActions):null;
  if(add)choose.after(add);
  function resizeEditor() {
    if (active?.field?.isConnected) resize(active.field);
  }
  folderWidth(panel,resizeEditor);
  function hide(restore) {
    if (panel.hidden) return;
    const align=macSidebar.beforeLayout();
    articles.leave();
    panel.hidden = true;
    watch.schedule();
    trigger.setAttribute('aria-expanded','false');
    document.body.classList.remove('workspace-open');
    resizeEditor();
    if (restore) macSidebar.restore(previous?.isConnected?previous:trigger);
    align?.();
    previous = null;
  }
  function toggle(skipPick=false) {
    if (pageBusy) return;
    if (!panel.hidden) return hide(true);
    const align=macSidebar.beforeLayout();
    previous = document.activeElement === document.body ? trigger : document.activeElement;
    panel.hidden = false;
    watch.schedule();
    trigger.setAttribute('aria-expanded','true');
    document.body.classList.add('workspace-open');
    resizeEditor();
    if(!root&&skipPick!==true)pick();
    else if(root)query.focus({preventScroll:true});
    align?.();
  }
  if(macSidebar.enabled){
    catalog.dismiss=()=>hide(false);
    catalog.present=mode=>{
      if(mode==='mac-sidebar'){
        toggle(true);
        if(!panel.hidden&&!root)choose.focus({preventScroll:true});
        return;
      }
      if(!root){
        if(waiting?.mode){waiting.mode=mode;return}
        if(!opening&&!waiting)pick(null,mode);
        return;
      }
      if(mode==='mac-search')return content.open();
      if(panel.hidden)toggle(true);
      articles.present(mode==='mac-articles');
      query.focus({preventScroll:true});
      query.select();
    };
  }
  function lock() {
    const busy = opening || !!waiting;
    trigger.disabled = pageBusy;
    panel.inert = pageBusy;
    choose.disabled = busy;
    visibility.button.disabled=busy||!root;
    if(add)add.disabled=busy||!root;
    findText.disabled=busy||!root;
    findFile.disabled=busy||(!desktop&&!root);
    refresh.disabled = busy || !root;
    tree.inert = busy;
  }
  function resetTree(value,visibilityChanged=false) {
    quick.reset();content.reset();afterOpen=null;
    catalog.clearMoves();
    root = value;
    unavailable=false;
    watch.reset();
    if(visibilityChanged)articles.refresh();
    else articles.reset();
    visibility.update();
    title.textContent = title.title = root?.name || '文件夹';
    if(!visibilityChanged)query.value = '';
    query.disabled = !root;
    order.row.hidden=!root;
    refilter();
    lock();
  }
  function pick(_event,mode) {
    if (pageBusy || opening || waiting) return;
    if (desktop) {
      waiting = {choosing:true,mode,owner:documentId};
      lock();
      message.textContent = '正在打开文件夹…';
      send('chooseFolder');
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    if (!('webkitdirectory' in input)) return notify('浏览器无法选择文件夹，请使用“打开”选择文档');
    input.webkitdirectory = true;
    input.multiple = true;
    input.onchange = () => {
      if (!input.files.length) return;
      const folder = webFolder(input.files);
      if (folder) resetTree(folder);
      else notify('没有找到可用的 Markdown 或文本文件');
    };
    input.click();
  }

  // Native keys are opaque. Never turn display labels or search terms into
  // filesystem paths. Listing is requested by expanding a folder or invoking Quick Open.
  function listFolder(item) {
    if (pageBusy || waiting) return;
    waiting = {item};
    lock();
    message.textContent = '正在读取文件夹…';
    send('listFolder',{key:item.key});
  }
  workspaceReply = info => {
    if (!desktop) return;
    // Only expose presentation metadata. These files have no native entry keys.
    if(info.otherFiles)info.otherFiles=info.otherFiles.map(({name,modified,created})=>
      ({name,modified,created,folder:false,other:true}));
    if (info.watch!=null) {watch.receive(info);return}
    if (info.type === 'cancelled'||info.type==='folderError')afterOpen=null;
    if (info.type === 'cancelled' && !waiting?.choosing) return;
    if (info.type === 'folderError' || info.type === 'cancelled') {
      if(waiting?.resolve){
        const {resolve}=waiting;waiting=null;lock();resolve(null);return;
      }
      const failed = info.type === 'folderError';
      // The native side invalidates old keys only after a new selection.
      const invalidated = failed && waiting?.choosing && !info.retain;
      const filtered=waiting?.visibility;
      waiting = null;
      if (invalidated) resetTree(null);
      else if(filtered){lock();articles.refresh();refilter()}
      else { lock(); render(); }
      if (failed) notify(info.message);
      return;
    }
    if (!waiting || info.type !== 'folder') return;
    const {item,choosing,resolve,visibility,mode,owner} = waiting;
    if (choosing ? !info.root : item.key !== info.key || info.root !== (item === root)) return;
    waiting = null;
    bindCurrent(info);
    if (info.root) {
      resetTree(info,visibility);
      if(mode&&owner===documentId&&!switching&&!pageBusy&&!composing&&!document.querySelector('dialog[open]'))
        catalog.present(mode);
      return;
    }
    item.entries = info.entries;
    item.pictures=info.pictures;item.picturesTruncated=info.picturesTruncated;
    item.otherFiles=info.otherFiles;item.otherFilesTruncated=info.otherFilesTruncated;
    item.stamp = info.stamp;
    item.truncated=info.truncated;
    if(resolve){lock();resolve(item.entries);return}
    if (query.value.trim()) filtered.set(item,true);
    else item.expanded = true;
    lock();
    render(item);
  };
  function webFolder(files,showHidden=false) {
    const dirs = new Map();
    const pictures = new Map(),media = new Map();
    let base;
    for (const file of files) {
      const parts = file.webkitRelativePath.split('/');
      if (parts.length < 2 || parts.at(-1) !== file.name ||
          parts.some(part => !part || part==='.' || part==='..' || /[\\:\p{Cc}]/u.test(part))) continue;
      const manuscript=/\.(md|markdown|mdown|mkd|txt|mdwn|mkdn|mkdown)$/i.test(file.name);
      const picture=/\.(png|jpe?g|gif|webp)$/i.test(file.name);
      const other=!manuscript&&!picture;
      // Keep the FileList for this selection only. An all-hidden folder
      // still needs a root so the user can opt in without picking it again.
      if (!base) base = {name: parts[0], entries:[],files,showHidden};
      if (parts[0] !== base.name) continue;
      if((!manuscript||!showHidden)&&parts.some((part,i)=>i>0&&part.startsWith('.')))continue;
      if(picture){
        if(file.type&&!/^image\/(png|jpeg|gif|webp)$/i.test(file.type))continue;
        pictures.set(file.webkitRelativePath,file);
      }
      // Media remains available to explicit in-document playback. Tree
      // metadata does not contain a File handle and never initiates a read.
      if(/\.(wav|mp3|m4a|mp4|m4v|webm|weba|ogg|oga|ogv|flac)$/i.test(file.name))
        media.set(file.webkitRelativePath,file);
      let parent = base, path = '';
      for (const name of parts.slice(1,-1)) {
        path += '/' + name;
        if (!dirs.has(path)) {
          const item = {folder:true,name,entries:[]};
          dirs.set(path, item);
          parent.entries.push(item);
        }
        parent = dirs.get(path);
        if(manuscript)parent.hasManuscripts=true;
        else if(picture)parent.hasPictures=true;
        else parent.hasOther=true;
      }
      if(picture){
        const list=parent.pictures??=[];
        if(list.length>=1024)parent.picturesTruncated=true;
        else list.push({folder:false,picture:true,name:file.name,modified:file.lastModified});
        continue;
      }
      if(other){
        const list=parent.otherFiles??=[];
        if(list.length>=1024)parent.otherFilesTruncated=true;
        else list.push({folder:false,other:true,name:file.name,modified:file.lastModified});
        continue;
      }
      workspaceImages.set(file,pictures);
      workspaceMedia.set(file,media);
      parent.entries.push({name:file.name,folder:false,file,modified:file.lastModified});
    }
    if (!base) return;
    // Keep resource-only subtrees out of the article/quick-open/search
    // queues, including a parent containing both image and attachment folders.
    function separate(folder){
      const side=folder.entries.filter(item=>item.folder&&!item.hasManuscripts);
      if(!side.length)return;
      folder.treeFolders=side;
      folder.entries=folder.entries.filter(item=>!item.folder||item.hasManuscripts);
    }
    separate(base);dirs.forEach(separate);
    return base;
  }
  async function select(item) {
    if (pageBusy || opening || waiting || item.other || item.picture) return;
    if (item.folder) {
      if (desktop && !item.entries) return listFolder(item);
      if (query.value.trim()) filtered.set(item, !filtered.get(item));
      else item.expanded = !item.expanded;
      render(item);
      return;
    }
    // The native session confirms discarding edits after reading the new
    // file successfully. Keep the old highlight until the open is accepted.
    if (desktop) return switchDocument('openEntry',{key:item.key});
    opening = true;
    lock();
    try {
      // Keep the standard dirty prompt, UTF-8 decoder and large-file path.
      await webOpen(item.file);
    } finally {
      opening = false;
      lock();
    }
  }
  function refilter() {
    limit = pageSize;
    tree.scrollTop = 0;
    filtered=new WeakMap();
    render();
  }
  // Include ancestors of matching files, without changing a folder's
  // ordinary expansion state. No file contents are inspected by the filter.
  function rows(keyword,watched) {
    const rows = [];
    const matches = name => name.normalize().toLowerCase().includes(keyword);
    function children(folder,prefix){
      const visible=[...(folder?.entries||[])];
      for(const branch of folder?.treeFolders||[])
        if(visibility.pictures&&branch.hasPictures||visibility.other&&branch.hasOther)visible.push(branch);
      if(visibility.pictures&&folder?.pictures)visible.push(...folder.pictures);
      if(visibility.other&&folder?.otherFiles)visible.push(...folder.otherFiles);
      return catalog.shown(visible,prefix).sort(order.compare);
    }
    function visit(item, parent, depth) {
      const path = parent ? parent.path + '/' + item.name : item.name;
      const row = {item, path, parent, depth};
      const at = rows.push(row);
      if (item.folder) {
        if (item.entries && (keyword || item.expanded)) {
          watched.push(item);
          for (const child of children(item,path+'/')) visit(child, row, depth+1);
        }
        if (keyword && rows.length > at && !filtered.has(item)) filtered.set(item,true);
        row.open = keyword ? !!filtered.get(item) : !!item.expanded;
      }
      if (keyword && rows.length === at && !matches(path)) rows.pop();
      else if (item.folder && !row.open) rows.length = at;
    }
    for (const child of children(root,'')) visit(child, null, 0);
    return rows;
  }
  function render(focus) {
    const tracked=tree.contains(document.activeElement);
    if(!focus&&tracked)focus=document.activeElement.workspaceEntry??document.activeElement.pictureEntry??document.activeElement.otherEntry;
    const scroll=tree.scrollTop;
    const keyword = query.value.trim().normalize().toLowerCase();
    const watched=articles.active?articles.folders:[];
    const list = articles.active?articles.results(keyword):rows(keyword,watched);
    watch.observe(watched);
    const truncated=!!root?.truncated||watched.some(item=>item.truncated);
    const imagesCut=!articles.active&&visibility.pictures&&(root?.picturesTruncated||watched.some(item=>item.picturesTruncated));
    const otherCut=!articles.active&&visibility.other&&(root?.otherFilesTruncated||watched.some(item=>item.otherFilesTruncated));
    if(focus)limit=Math.max(limit,list.findIndex(row=>row.item===focus)+1);
    const fragment = document.createDocumentFragment();
    let selected,lastFolder;
    for (const row of list.slice(0, limit)) {
      const {item,open,path,depth} = row;
      if(articles.grouped&&lastFolder!==row.folder){
        lastFolder=row.folder;
        const heading=document.createElement('div');heading.className='folder-section';
        heading.textContent=lastFolder.slice(0,-1)||root.name;fragment.append(heading);
      }
      const node = row.node = document.createElement('button');
      if(row.parent&&!row.parent.firstChild)row.parent.firstChild=node;
      node.type = 'button';
      node.title = path;
      if(item.other)node.otherEntry=item;
      else if(item.picture)node.pictureEntry=item;
      else node.workspaceEntry=item;
      node.draggable=!item.other&&(desktop||!item.folder);
      node.className = item.folder ? 'workspace-folder' : item.picture?'workspace-picture':item.other?'workspace-other':'workspace-file';
      node.style.setProperty('--depth',Math.min(depth,8));
      if (item.folder) {
        node.setAttribute('aria-expanded',String(open));
        node.append(icon('M7 4l6 6-6 6'));
      } else if(item.other){
        node.append(icon('M13 5l-7 7a2 2 0 0 0 3 3l7-7a4 4 0 0 0-6-6l-7 7a6 6 0 0 0 9 8l5-5'));
      } else if(item.picture){
        node.append(icon('M2 3h16v14H2ZM2 14l5-5 4 4 3-3 4 4M12 7a1 1 0 1 0 2 0 1 1 0 1 0-2 0'));
        node.setAttribute('aria-label','图片 · '+item.name);
        node.oncontextmenu=e=>{e.preventDefault();e.stopPropagation();catalog.showPicture(item,path,node)};
      } else {
        node.append(icon('M5 2.5h6L15.5 7v10.5H5ZM11 3v4h4'));
        if (desktop ? item.key === currentKey : item.file === browserFile) node.setAttribute('aria-current','page');
      }
      const label = document.createElement('bdi');
      label.textContent = item.name;
      if(articles.active&&!articles.grouped){
        const location=document.createElement('small');location.textContent=row.folder.slice(0,-1)||root.name;
        label.append(location);
      }
      const stamp=order.date(item);
      if(stamp){const date=document.createElement("small");date.textContent=stamp;label.append(date)}
      node.append(label);
      if (item === focus) selected = node;
      fragment.append(node);
      if(item.other){
        bindOtherFile(node,item,path,row.parent?.node);
        continue;
      }
      const tabGesture=e=>!item.picture&&catalog.openTab&&!item.folder&&e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey;
      if(catalog.openTab&&!item.folder&&!item.picture)node.setAttribute('aria-keyshortcuts','Alt+Enter Shift+Enter');
      node.onclick = event => {
        if(item.picture)return catalog.showPicture(item,path,node);
        if(tabGesture(event))return node.isConnected&&catalog.openTab(item);
        if(desktop&&!item.folder&&event.shiftKey)return independentWindow(item);
        select(item);
      };
      node.onkeydown = event => {
        if(event.key==='Enter'&&tabGesture(event)){
          event.preventDefault();event.stopPropagation();
          if(node.isConnected&&!event.isComposing&&!event.repeat)catalog.openTab(item);
          return;
        }
        if(item.picture&&(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10')){
          event.preventDefault();event.stopPropagation();catalog.showPicture(item,path,node);return;
        }
        if(desktop&&!item.folder&&!item.picture&&event.key==='Enter'&&event.shiftKey){
          event.preventDefault();independentWindow(item);return;
        }
        if (!['ArrowLeft','ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        const left = event.key === 'ArrowLeft';
        if (item.folder && open === left) select(item);
        else if (left) row.parent?.node.focus();
        else if (open) row.firstChild?.focus();
      };
    }
    if (list.length > limit) {
      const more = document.createElement('button');
      more.textContent = '显示更多 · 还有 ' + (list.length-limit) + ' 项';
      more.onclick = () => {
        if (pageBusy || opening || waiting) return;
        const next = list[limit].item;
        limit += pageSize;
        render(next);
      };
      fragment.append(more);
    }
    tree.replaceChildren(fragment);
    tree.scrollTop=scroll;
    const limits=[truncated&&'部分目录项目过多，只列出了前 5,000 项',
      imagesCut&&'每个文件夹最多显示 1,024 张图片',otherCut&&'每个文件夹最多显示 1,024 个其他文件'];
    const empty=!list.length&&(keyword?'没有匹配的项目':
      !articles.active&&!visibility.other&&(root?.otherFiles?.length||root?.treeFolders?.some(item=>item.hasOther))?
        '可在文件显示规则中开启“其他文件”':'此文件夹没有可用文档');
    message.textContent = articles.message||(waiting ? '正在读取文件夹…' :
      unavailable ? '暂时无法检查目录变化，将自动重试' :
      !root ? '选择文件夹，浏览 Markdown 或文本文件' :
      [empty,...limits].filter(Boolean).join('。'));
    if (selected && !panel.hidden) selected.focus({preventScroll:true});
    else if(tracked&&!panel.hidden&&!waiting)query.focus({preventScroll:true});
  }
  query.oninput = refilter;
  panel.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229 || event.target.closest('#outline-panel')) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (query.value) { query.value = ''; refilter(); query.focus(); }
      else hide(true);
    }
    if (!['ArrowUp','ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const node = event.target;
    const nodes=[...tree.querySelectorAll('button')];
    const next=nodes[nodes.indexOf(node)+(event.key==='ArrowDown'?1:-1)];
    (tree.contains(node)?next||query:nodes[0])?.focus();
  });
  document.addEventListener('pointerdown', event => {
    if(macSidebar.enabled&&event.target.closest('#mac-open-sidebar'))return;
    if (narrow.matches && !trigger.contains(event.target) && !panel.contains(event.target) &&
        !event.target.closest('dialog')) hide(false);
  }, true);
  resetHooks.push(() => {
    if (desktop && (!fileInfo.saved||fileInfo.pathChanged)) {
      currentKey = fileInfo.entryKey;
      currentName = state.name;
    }
    const request=afterOpen;
    afterOpen=null;
    if(request&&catalog.current(request.item))queueMicrotask(()=>{
      if(catalog.current(request.item))request.then();
    });
    if (narrow.matches) hide(false);
    if (root) render();
  });
  hooks.status.push(() => {
    if (currentKey && currentName !== state.name) {
      currentKey = null;
      tree.querySelector('[aria-current]')?.removeAttribute('aria-current');
    }
    lock();
  });
  resetTree(null);
});
