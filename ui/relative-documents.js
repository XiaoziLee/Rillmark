// A document opened from a catalog stays within its selected tree. For
// standalone Mac files the host resolves links and confirms the full path.
let connectDocumentLinks;
(() => {
  const extension=/\.(md|markdown|mdown|mkd|txt|mdwn|mkdn|mkdown)$/i;
  let serial=0;

  function reference(raw) {
    const hash=raw.indexOf('#');
    const path=hash<0?raw:raw.slice(0,hash);
    const fragment=hash<0?'':raw.slice(hash+1);
    if (!path || path.length>4096) return;
    const parts=[];
    for (const component of path.split('/')) {
      if (component==='.' || component==='..') {
        parts.push(component);
        continue;
      }
      let name;
      try { name=decodeURIComponent(component); }
      catch { return; }
      if (!name || name.trim()!==name || name.startsWith('.') || name==='~' ||
          /[\/\\:?\p{Cc}]/u.test(name)) return;
      parts.push(name);
    }
    const name=parts.pop();
    if (!name || name.startsWith('.') || name.includes('.') && !extension.test(name)) return;
    return {parts,name,fragment};
  }

  // The active file was selected from an already listed directory. Never
  // scan unrelated folders to guess a base from a potentially duplicate name.
  function locate(catalog,root) {
    const stack=[{dir:root,parent:null}];
    while (stack.length) {
      const here=stack.pop();
      for (const item of here.dir.entries||[]) {
        if (item.folder) {
          if (item.entries) stack.push({dir:item,parent:here});
        } else if (catalog.current(item)) return {item,here};
      }
    }
  }

  // Only accept a drag started by this tree in this document. The OS drag
  // payload contains neither the path nor any key usable by the native side.
  connectDocumentLinks=(catalog,tree)=>{
    let drag;
    const writable=()=>!pageBusy&&!switching&&!composing&&!state.readOnly&&!streamInput.pending;
    const type='application/x-rillmark-entry';
    function prepare(item,path){
      const root=catalog.root();
      const origin=root&&locate(catalog,root);
      if(!origin){notify('请先从文件夹打开作为链接起点的文稿');return}
      const parent=[];
      for(let p=origin.here;p.parent;p=p.parent)parent.unshift(p.dir.name);
      const parts=path.split('/');
      while(parent.length&&parent[0]===parts[0]){parent.shift();parts.shift()}
      if(item.picture)return treePictureReference(item,parts,parent.length,root,origin.item);
      const dest='../'.repeat(parent.length)+parts.map(part=>encodeURIComponent(part)
        .replace(/[()']/g,c=>'%'+c.charCodeAt(0).toString(16))).join('/');
      const label=item.name.replace(extension,'').replace(/[\\[\]_*~`<>&$!^=|]/g,'\\$&');
      if(!reference(dest)){notify('名称无法用于文稿链接');return}
      return {root,origin:origin.item,text:'['+label+']('+dest+')'};
    }
    function insert(ref,event){
      if(!ref||ref.root!==catalog.root()||!catalog.current(ref.origin)||!writable())return;
      const block=event&&blocks.find(b=>b.node?.contains(event.target));
      let at=active?.field?active.start+active.field.selectionEnd:state.caret;
      if(event&&active?.field&&active.node?.contains(event.target)){
        if(!state.raw&&['code','math','metadata'].includes(active.block.kind))
          return notify('请先选择正文中的插入位置');
        const offset=fieldDropOffset(active.field,event);
        if(!Number.isInteger(offset)||offset<0||offset>active.field.value.length)
          return notify('无法确认拖入位置，请把链接拖到正文文字处');
        at=active.start+offset;
      }else if(block&&block!==active?.block){
        if(!state.raw&&!['paragraph','heading','list','quote'].includes(block.kind))
          return notify('请把链接拖到正文段落');
        at=pointerOffset(event,block);
        if(at==null)return notify('无法确认公式位置，请先选择正文中的插入位置');
      }else if(!state.raw&&active&&(!active.field||['code','math','metadata'].includes(active.block.kind))){
        return notify('请先选择正文中的插入位置');
      }else if(event&&state.text.length)return notify('请把链接拖到正文段落');
      if(!Number.isInteger(at)||at<0||at>state.text.length)return;
      if(event)at=graphemeAt(state.text,at)?.[0]??at;
      replaceRange(at,at,ref.text);
      if(state.raw)draw(state.caret);else draw();
    }
    catalog.insertLink=(item,path)=>insert(prepare(item,path));
    catalog.showPicture=treePicturePreview(prepare,insert,writable,catalog);
    tree.addEventListener('dragstart',event=>{
      drag=null;
      const node=event.target.closest('.workspace-file,.workspace-picture');
      if(!node)return;
      if(!writable()&&(!desktop||node.pictureEntry)){event.preventDefault();return}
      drag={root:catalog.root(),item:node.workspaceEntry??node.pictureEntry,path:node.title,node,ticket:treeDragTicket()};
      event.dataTransfer.effectAllowed=desktop&&!node.pictureEntry?'copyMove':'copy';
      event.dataTransfer.setData(type,drag.ticket);
    });
    window.addEventListener('blur',()=>{drag=null});
    tree.addEventListener('dragend',()=>{drag=null});
    resetHooks.push(()=>{drag=null});
    paper.addEventListener('dragover',e=>{
      if(drag&&writable()){e.preventDefault();e.dataTransfer.dropEffect='copy'}
    });
    paper.addEventListener('drop',e=>{
      if(!drag||e.dataTransfer.getData(type)!==drag.ticket){drag=null;return}
      e.preventDefault();const {root,item,path,node}=drag;drag=null;
      if(node.isConnected&&root===catalog.root()&&writable())insert(prepare(item,path),e);
    });
  };

  function match(entries,name,folder) {
    const stem=!folder&&!extension.test(name);
    const normalized=name.normalize();
    const folded=normalized.toLowerCase();
    let result,score=0,ambiguous=false;
    for (const entry of entries) {
      if (!!entry.folder!==folder || !folder&&!extension.test(entry.name)) continue;
      const value=stem?entry.name.replace(extension,''):entry.name;
      const rank=value===name?3:value.normalize()===normalized?2:value.normalize().toLowerCase()===folded?1:0;
      if (!rank || rank<score) continue;
      ambiguous=score===rank;
      result=entry;
      score=rank;
    }
    if (ambiguous) throw Error('存在重名项目，请写明完整文件名');
    if (!result && folder) throw Error('找不到目标文件夹');
    return result;
  }

  async function open(link,ref,block,index,nativeDestination) {
    const catalog=workspaceCatalog,root=catalog?.root();
    const origin=root && locate(catalog,root);
    if (!origin) {
      if(nativeDestination&&diskChanges.bound()){
        return switchDocument('openLink',{destination:nativeDestination});
      }
      return notify('请先从已选文件夹中打开当前文档');
    }
    const id=++serial;
    const valid=()=>id===serial && root===catalog.root() && catalog.current(origin.item) &&
      link.isConnected && !composing && !pageBusy && !switching && !state.raw;
    let parent=origin.here;
    const dirs=[];
    for (const part of ref.parts) {
      if (part==='.') continue;
      if (part!=='..') dirs.push(part);
      else if (dirs.length) dirs.pop();
      else if (parent.parent) parent=parent.parent;
      else return notify('该链接超出已选文件夹');
    }
    try {
      let item=parent.dir;
      const trail=[];
      for(let step=parent;step;step=step.parent)trail.unshift(step.dir.name);
      const route=[...dirs,ref.name];
      for (const [i,name] of route.entries()) {
        const entries=await catalog.children(item);
        if (!valid()) return;
        if (!entries) throw Error('无法读取目标文件夹');
        const target=match(entries,name,i<route.length-1);
        if(!target){
          const filename=extension.test(name)?name:name+'.md';
          if(!state.readOnly&&catalog.offerLinkedFile?.(item,trail.join('/'),filename,
              ()=>valid()&&!state.readOnly))return;
          throw Error('在当前文件夹中找不到该文档');
        }
        item=target;
        if(item.folder)trail.push(item.name);
      }
      const same=catalog.current(item);
      const point=headingIndex.virtual()?flow.store.point(block.start):{page:0,offset:block.start};
      // Always use the normal open path and its pending-save/dirty guards.
      // onOpen runs only if the new file was actually accepted.
      await catalog.open(item,()=>{
        if (catalog.root()!==root || !catalog.current(item)) return;
        if (ref.fragment) jumpHeadingFragment(ref.fragment,same?{point,index,documentLink:true}:null);
        else if (same) {
          if (headingIndex.virtual()) void flow.jump({page:0,offset:0},undefined,false);
          else scrollPane.scrollTop=0;
        }
      });
    } catch (error) {
      if (valid()) notify(error.message);
    }
  }
  hooks.mount.push((node,block)=>{
    if (state.raw || block.kind==='export' || !block.html?.includes('data-document=')) return;
    node.querySelectorAll('a[data-document]').forEach((link,index)=>{
      const destination=link.dataset.document;
      const absolute=/^(?:\/|file:\/\/\/|[a-z]:\/)/i.test(destination);
      const ref=absolute?null:reference(destination);
      const editOnClick=desktop&&window.__rillMac===true;
      const nativeRelative=editOnClick&&ref&&extension.test(ref.name);
      if(absolute?!desktop:(!ref||!workspaceCatalog?.root()&&!nativeRelative))return;
      link.setAttribute('role','link');
      link.tabIndex=0;
      function follow(event) {
        if (event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        if(pageBusy||switching||state.raw||composing)return;
        if(absolute){
          if(event.isTrusted) switchDocument('openLink',{destination});
          return;
        }
        if(nativeRelative&&!workspaceCatalog?.root()&&!diskChanges.bound())
          return notify('请先保存当前文稿，再打开相对链接');
        void open(link,ref,block,index,nativeRelative&&event.isTrusted?destination:null);
      }
      if(editOnClick&&!state.readOnly)link.setAttribute('aria-description','单击编辑链接，按住 ⌘ 单击打开文稿');
      link.onclick=e=>{
        if(editOnClick&&!state.readOnly&&!e.metaKey&&!e.ctrlKey)return;
        follow(e);
      };
      link.onkeydown=e=>{if (e.key==='Enter') follow(e);};
    });
  });
  hooks.start.push(()=>{
    pageReset.push(()=>serial++);
    hooks.changes.push(()=>serial++);
    document.addEventListener('keydown',e=>{if(e.key==='Escape') serial++;});
  });
})();
