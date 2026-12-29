// The page never navigates. Only the last explicit action of the dialog
// transfers a normalized web URL to a different browser context.
const webActions=(()=>{
  let current;
  function address(raw){
    if(!raw||raw.length>8192||!/^https?:\/\/[^@/?#]+(?:[/?#]|$)/i.test(raw)||/[\s\p{Cc}\\<>"]/u.test(raw))return;
    try{
      const url=new URL(raw);
      if(!url.username&&!url.password&&url.hostname&&url.href.length<=8192)return url;
    }catch{}
  }
  function open(raw,configure){
    if(current||switching||pageBusy||composing||document.querySelector('dialog[open]'))return;
    const box=document.createElement('dialog');box.id='web-action';
    box.innerHTML='<strong></strong><section></section><p dir="ltr"></p><code dir="ltr"></code>'+
      '<small>确认后将在浏览器打开此网址。</small><div><button>取消</button><button id="web-accept">打开浏览器</button></div>';
    const get=s=>box.querySelector(s);
    const accept=get('#web-accept'),cancel=get('button');
    let destination;
    function update(raw){
      destination=address(raw);
      get('p').textContent=destination?.host??'请输入有效网址';
      get('code').textContent=destination?.href??'';
      accept.disabled=!destination;
    }
    function close(){
      if(current!==close)return;
      current=null;box.close();box.remove();
    }
    const save=configure?.(box,update);
    if(!configure){get('strong').textContent='在浏览器打开外部链接';update(raw)}
    box.setAttribute('aria-label',get('strong').textContent);
    cancel.onclick=close;
    box.oncancel=e=>{e.preventDefault();close()};
    accept.onclick=()=>{
      if(!destination||switching||pageBusy)return;
      const url=destination.href;
      save?.();close();
      if(desktop)send('openExternal',{url});
      else window.open(url,'_blank','noopener,noreferrer');
    };
    current=close;
    document.body.append(box);box.showModal();cancel.focus();
  }
  hooks.mount.push((node,block)=>{
    if(block.kind==='export'||state.raw||!block.html?.includes('data-external='))return;
    for(const link of node.querySelectorAll('a[data-external]')){
      const url=address(link.dataset.external);
      if(!url)continue;
      link.tabIndex=0;link.setAttribute('role','link');
      link.setAttribute('aria-description',state.readOnly?
        '单击或按回车键确认外部链接':'按住 ⌘ 或 Ctrl 单击，或按回车键确认外部链接');
      const follow=e=>{e.preventDefault();e.stopPropagation();open(url.href)};
      link.onclick=e=>{
        if(e.defaultPrevented||e.shiftKey||e.altKey||e.button!==0)return;
        // A drag to select link text also produces a click in some engines.
        const plain=state.readOnly&&getSelection()?.isCollapsed;
        if(plain||e.metaKey||e.ctrlKey)follow(e);
      };
      link.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)follow(e)};
    }
  });
  hooks.start.push(()=>resetHooks.push(()=>current?.()));
  return {address,open};
})();
