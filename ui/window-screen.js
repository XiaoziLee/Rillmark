// The host owns desktop windows. In the browser request only the editor
// root so a video or other element's own fullscreen state stays independent.
const windowScreen=(()=>{
  const root=document.documentElement;
  const mac=/Mac|iPhone|iPad/.test(navigator.platform);
  const element=()=>document.fullscreenElement||document.webkitFullscreenElement;
  const enter=root.requestFullscreen||root.webkitRequestFullscreen;
  const leave=document.exitFullscreen||document.webkitExitFullscreen;
  const supported=desktop||!!(enter&&leave&&(document.fullscreenEnabled??document.webkitFullscreenEnabled??true));
  let enabled=false,switchingScreen=false,command,hint,shortcut,quick,closeMenu;
  function refresh(){
    if(!command)return;
    const label=enabled?'退出全屏':'进入全屏';
    command.firstChild.textContent=label;
    command.setAttribute('aria-pressed',String(enabled));
    command.disabled=!supported;
    command.title=supported?label:'当前浏览器不支持全屏，请使用浏览器菜单';
    shortcut=desktop?(mac?'⌃⌘F':shortcutEditor.taken('F11')?'':'F11'):'';
    hint.textContent=shortcut;
    quick.hidden=!supported||(!enabled&&!state.raw);
    quick.title=label;
    quick.setAttribute('aria-label',label);
    quick.setAttribute('aria-pressed',String(enabled));
    document.body.classList.toggle('fullscreen',enabled);
  }
  function receive(reply){
    if(!desktop||typeof reply.active!=='boolean')return;
    enabled=reply.active;refresh();
  }
  function sync(){
    enabled=element()===root;
    refresh();
  }
  // Preserve the visible caret across a wrap-width change, without drawing
  // a fresh editor or restoring an old selection over intervening input.
  let release;
  function holdLine(){
    release?.();
    const field=active?.field;
    if(!field||field.value.length>65536||paper.classList.contains('typewriter-mode'))return;
    const area=scrollPane.getBoundingClientRect();
    const y=caretY(field);
    if(y<area.top||y>area.bottom||!area.height)return;
    const fraction=(y-area.top)/area.height;
    const events=['pointerdown','touchstart','keydown','wheel','compositionstart','beforeinput'];
    const watch=new ResizeObserver(()=>{
      if(field!==active?.field||!field.isConnected||composing){stop();return}
      const rect=scrollPane.getBoundingClientRect();
      const delta=caretY(field)-rect.top-fraction*rect.height;
      if(Math.abs(delta)>1)scrollPane.scrollTop+=delta;
    });
    const timer=setTimeout(stop,1200);
    function stop(event){
      if(event?.type==='keydown'&&event.repeat&&['F11','f','Escape'].includes(event.key))return;
      clearTimeout(timer);watch.disconnect();release=null;
      for(const event of events)document.removeEventListener(event,stop,true);
    }
    release=stop;
    for(const event of events)document.addEventListener(event,stop,{capture:true,passive:true});
    watch.observe(scrollPane);
  }
  async function toggle(exit=false){
    if(!supported||switchingScreen||pageBusy||switching||composing||document.querySelector('dialog[open]'))return;
    closeMenu?.();
    holdLine();
    switchingScreen=true;
    try{
      if(desktop)send('fullscreen',{action:exit?'exit':'toggle'});
      else if(element()===root)await leave.call(document);
      else if(!exit&&!element())await enter.call(root);
    }catch{
      release?.();
      notify('全屏切换未完成，请检查窗口或浏览器权限');
    }finally{
      switchingScreen=false;
      if(!desktop)sync();
    }
  }
  function attach(panel,close){
    closeMenu=close;
    command=document.createElement('button');command.type='button';command.id='fullscreen';
    hint=document.createElement('kbd');hint.setAttribute('aria-hidden','true');
    command.append('进入全屏',hint);command.onclick=()=>toggle();panel.append(command);
    quick=button('header nav:last-child','','进入全屏',()=>toggle(),'window-screen');
    quick.innerHTML='<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M2 6V2h4m4 0h4v4m0 4v4h-4m-4 0H2v-4"/></svg>';
    $('#source').before(quick);
    if(!desktop){
      document.addEventListener('fullscreenchange',sync);
      document.addEventListener('webkitfullscreenchange',sync);
      sync();
    }
    let raw;
    hooks.status.push(()=>{if(raw!==state.raw){raw=state.raw;refresh()}});
    hooks.key.unshift((e,key,mod)=>{
      if(!desktop||e.shiftKey||e.altKey||switching||pageBusy||e.target.closest('dialog'))return false;
      // Keep browser F11 and user-defined bindings intact. Escape first
      // belongs to the focused popup, search, cell or composition session.
      const toggleKey=mac?e.ctrlKey&&e.metaKey&&key==='f':
        !mod&&key==='f11'&&!shortcutEditor.taken('F11');
      const exit=enabled&&key==='escape'&&!mod&&
        (e.target===document.body||e.target===active?.field||e.target===quick)&&
        !$('#find-panel,#page-search,#view-panel,#outline-panel:not(.docked),#export-panel,#stream-selection,[role=menu]:not([hidden])');
      if(!toggleKey&&!exit)return false;
      e.preventDefault();
      if(!e.repeat)toggle(exit);
      return true;
    });
    refresh();
  }
  return {attach,toggle,receive,refresh};
})();
