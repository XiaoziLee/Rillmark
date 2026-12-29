// List mode discovers names on demand. A slow enumeration may populate
// the shared catalog but cannot restore a list after switching to the tree.
function folderList(panel,query,api,order,changed,render){
  const modes=document.createElement('div');
  modes.id='workspace-modes';
  modes.innerHTML='<button aria-pressed="true">文件树</button><button id="workspace-outline" aria-pressed="false">大纲</button><button aria-pressed="false">文章列表</button>';
  const [tree,outline,list]=modes.children;
  outline.title='在文件夹侧栏显示文稿大纲';
  let showing=false;
  outline.onclick=()=>{
    if(showing)return;
    sidebarOutline.show(panel,()=>{
      panel.classList.remove('workspace-outline');
      showing=false;labels();
    },api.afterHeading);
    showing=!!panel.querySelector('#outline-panel');
    panel.classList.toggle('workspace-outline',showing);labels();
  };
  hooks.status.push(()=>{outline.disabled=state.raw||pageBusy});
  const leave=()=>{if(showing)sidebarOutline.close()};
  const group=document.createElement('button');
  group.title='按目录分组 / 全部混排';group.setAttribute('aria-label','文章按目录分组');
  order.row.append(group);
  panel.insertBefore(modes,query);
  const placeholder=query.placeholder;
  let flat=false,grouped=true,ticket=0,rows=[],busy=false,partial=false,folders=[],syncing=false;
  function labels(){
    tree.setAttribute('aria-pressed',String(!flat&&!showing));
    list.setAttribute('aria-pressed',String(flat&&!showing));
    outline.setAttribute('aria-pressed',String(showing));
    group.setAttribute('aria-pressed',String(grouped));
    group.textContent=grouped?'目录分组':'全部混排';
    group.hidden=!flat;order.group.hidden=flat;
    query.placeholder=flat?'筛选文件或路径':placeholder;
    query.setAttribute('aria-label',query.placeholder);
    panel.classList.toggle('workspace-list',flat);
  }
  async function scan(id,loadedOnly=false){
    const queue=[{item:api.root(),path:''}];
    folders=[];syncing=false;
    let last=performance.now();
    for(let i=0;i<queue.length&&id===ticket;i++){
      const {item,path}=queue[i];
      if(i)folders.push(item);
      if(!item.entries&&loadedOnly){syncing=true;continue}
      const entries=item.entries??await api.children(item);
      if(id!==ticket)return;
      if(!entries){partial=true;continue}
      for(const file of api.shown(entries,path)){
        if(file.folder)queue.push({item:file,path:path+file.name+'/'});
        else rows.push({item:file,path:path+file.name,folder:path,depth:0});
      }
      if(performance.now()-last>150){
        last=performance.now();render();
        await new Promise(resolve=>setTimeout(resolve,0));
      }
    }
    if(id===ticket){busy=false;render()}
  }
  function reset(){
    leave();ticket++;flat=busy=partial=syncing=false;rows=[];folders=[];
    modes.hidden=!api.root();labels();
  }
  list.onclick=()=>{
    leave();
    if(!api.root()||flat)return;
    flat=busy=true;partial=false;
    labels();changed();scan(++ticket);
  };
  tree.onclick=()=>{leave();if(flat){reset();changed()}};
  group.onclick=()=>{grouped=!grouped;labels();changed()};
  function results(keyword){
    const collator=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'});
    const sorted=rows.filter(row=>row.path.normalize().toLowerCase().includes(keyword));
    return sorted.sort((a,b)=>(grouped&&collator.compare(a.folder,b.folder))||
      order.compare(a.item,b.item)||collator.compare(a.path,b.path));
  }
  function refresh(loadedOnly=false){
    if(!flat)return;
    rows=[];busy=true;partial=false;scan(++ticket,loadedOnly);
  }
  return {leave,reset,results,refresh,present:flat=>flat?list.click():tree.click(),
    get active(){return flat},get grouped(){return flat&&grouped},
    get folders(){return folders},get busy(){return busy},
    get message(){return busy?'正在读取文章列表…':partial?'部分目录读取失败':syncing?'正在检查新目录…':''}};
}
