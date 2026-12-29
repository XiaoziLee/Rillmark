// Both bars can independently overlay the page. Keyboard navigation,
// pointer reveals and touch handles share the same focus restoration.
function editorBar(bottom){
  const id=bottom?'statusbar':'toolbar',label=bottom?'底部栏':'顶部栏';
  const key='rillmark.'+id+'.autoHide',trigger=bottom?'F6':'F10';
  const peekClass=id+'-peek';
  const compact=bottom&&desktop&&window.__rillMac===true;
  let auto=false,item,edge,hint,head,prior,timer;
  auto=desktop&&window.__rillMac===true;
  try{
    const stored=localStorage.getItem(key);
    if(stored!==null)auto=stored==='1';
  }catch{}
  function refresh(){
    if(!item)return;
    const shortcut=shortcutEditor.taken(trigger)?'Ctrl+'+trigger:trigger;
    hint.textContent=shortcut;
    item.title=(compact?'点按左下角的 Aa':'将指针移到窗口'+(bottom?'底部':'顶部'))+'或按 '+shortcut+' 唤出，Esc 返回';
    item.setAttribute('aria-pressed',String(auto));
    edge.title='显示'+label+' ('+shortcut+')';
    edge.setAttribute('aria-keyshortcuts',shortcut.replace('Ctrl+','Control+'));
    const body=document.body;
    body.classList.toggle(id+'-auto',auto);
    if(!auto)hide();
  }
  function cancel(){clearTimeout(timer);timer=null}
  function hide(){
    cancel();
    document.body.classList.remove(peekClass);
  }
  function later(ms=240){
    cancel();timer=setTimeout(hide,ms);
  }
  function peek(){
    cancel();
    document.body.classList.add(peekClass);
  }
  function buttons(){
    return [...head.querySelectorAll('button:enabled:not([hidden]),#count')].filter(el=>el.getClientRects().length);
  }
  function focus(el){
    if(!el)return;
    el.focus({preventScroll:true});
    el.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  function restore(){
    const destination=prior?.isConnected?prior:active?.field;
    prior=null;
    if(destination?.isConnected&&!destination.disabled&&destination!==document.body)
      destination.focus({preventScroll:true});
    if(head.contains(document.activeElement))document.activeElement.blur();
    hide();
  }
  function keys(e,key,mod){
    if(!auto||pageBusy||switching||e.altKey||e.shiftKey||e.metaKey||e.target.closest('dialog'))return false;
    const inside=head.contains(e.target);
    if(key===trigger.toLowerCase()&&(e.ctrlKey||!shortcutEditor.taken(trigger))){
      e.preventDefault();
      if(e.repeat)return true;
      if(inside)restore();
      else{
        prior=document.activeElement;
        if(compact){peek();later(3600)}
        focus(buttons()[0]);
      }
      return true;
    }
    if(!inside||mod)return false;
    if(key==='escape'){e.preventDefault();restore();return true}
    if(!['arrowleft','arrowright','home','end'].includes(key))return false;
    e.preventDefault();
    const list=buttons(),at=list.indexOf(e.target);
    focus(key==='home'?list[0]:key==='end'?list.at(-1):
      list[(at+(key==='arrowright'?1:-1)+list.length)%list.length]);
    return true;
  }
  function attach(panel,close){
    head=document.querySelector(bottom?'body>footer':'body>header');
    head.id=bottom?'editor-footer':'editor-header';
    edge=document.createElement('button');
    edge.type='button';edge.id=id+'-edge';edge.tabIndex=-1;
    edge.setAttribute('aria-label','显示'+label);
    edge.setAttribute('aria-controls',head.id);
    edge.onmousedown=e=>e.preventDefault();
    edge.onclick=()=>{peek();later(3200)};
    document.body.append(edge);
    item=document.createElement('button');item.type='button';item.id='hide-'+id;
    hint=document.createElement('kbd');hint.setAttribute('aria-hidden','true');
    item.append('自动隐藏'+label,hint);
    item.onclick=()=>{
      close();auto=!auto;refresh();
      try{localStorage.setItem(key,auto?'1':'0')}catch{return notify(label+'偏好仅在当前窗口生效')}
      if(auto)notify(item.title);
    };
    panel.append(item);
    hooks.key.unshift(keys);
    document.addEventListener('focusin',e=>{
      if(!auto||e.target===edge)return;
      hide();
      if(head.contains(e.target)&&!head.contains(e.relatedTarget)&&!e.relatedTarget?.closest('#view-panel,#export-panel,#outline-panel'))
        prior=e.relatedTarget||prior;
    });
    document.addEventListener('pointermove',e=>{
      if(!auto||e.buttons||e.pointerType==='touch'||pageBusy||switching)return;
      if(!compact&&(bottom?innerHeight-e.clientY:e.clientY)<=5&&!document.querySelector('dialog[open]'))peek();
      else if(head.contains(e.target))cancel();
      else if(document.body.classList.contains(peekClass)&&!timer)later();
    },{passive:true});
    head.addEventListener('pointerleave',()=>{if(auto)later()});
    document.addEventListener('pointerdown',e=>{
      if(!auto||e.target===edge||head.contains(e.target))return;
      hide();
    },true);
    window.addEventListener('blur',hide);
    resetHooks.push(()=>{prior=null;hide()});
    refresh();
  }
  return {attach,refresh,toggle:()=>item.click(),peek:()=>{peek();later(3600)}};
}
const topBar=editorBar(false),statusBar=editorBar(true);
