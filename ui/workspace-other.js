// An attachment is a label, never a document key, drag source or file handle.
function bindOtherFile(node,item,path,parent){
  node.setAttribute('aria-label','其他文件 · '+item.name);
  node.setAttribute('aria-haspopup','dialog');
  const copy=()=>{if(node.isConnected)copyAs('markdown',path)};
  function show(){
    if(!node.isConnected||pageBusy||switching||composing||document.querySelector('dialog[open]'))return;
    // A prior dialog can still be waiting for its asynchronous close event.
    document.querySelector('#workspace-other-info:not([open])')?.remove();
    const box=document.createElement('dialog');
    box.id='workspace-other-info';box.setAttribute('aria-label','其他文件');
    box.innerHTML='<strong dir="auto"></strong><small></small><div>'+
      '<button autofocus>关闭</button><button>复制相对路径</button></div>';
    box.querySelector('strong').textContent=path;
    const dates=[];
    for(const [key,label] of [['modified','修改'],['created','创建']]){
      if(item[key]!=null)dates.push(label+'于 '+new Date(item[key]).toLocaleString());
    }
    box.querySelector('small').textContent=dates.join(' · ')||'日期未知';
    const [dismiss,copyPath]=box.querySelectorAll('button');
    dismiss.onclick=()=>box.close();
    copyPath.onclick=()=>{copy();box.close()};
    box.onclose=()=>box.remove();
    document.body.append(box);box.showModal();
  }
  node.onclick=e=>{if(!e.shiftKey&&!e.altKey&&!e.metaKey&&!e.ctrlKey)show()};
  node.oncontextmenu=e=>{e.preventDefault();e.stopPropagation();show()};
  node.ondragstart=e=>{e.preventDefault();e.stopPropagation()};
  node.onkeydown=e=>{
    if(e.isComposing||e.keyCode===229)return;
    const menu=e.key==='ContextMenu'||e.shiftKey&&e.key==='F10';
    const command=e.metaKey||e.ctrlKey;
    if(e.key==='ArrowLeft'){e.preventDefault();parent?.focus();return}
    const clipboard=command&&['c','x','v'].includes(e.key.toLowerCase());
    // Keep ordinary window commands (Save, Find, next window) available.
    if(!menu&&!clipboard&&!['Enter',' ','Delete','Backspace','F2'].includes(e.key))return;
    e.preventDefault();e.stopPropagation();
    if(e.repeat)return;
    if(menu||!command&&!e.shiftKey&&!e.altKey&&['Enter',' '].includes(e.key))show();
    else if(command&&!e.shiftKey&&!e.altKey&&e.key.toLowerCase()==='c')copy();
  };
}
