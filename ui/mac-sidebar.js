// AppKit's View menu and the small Mac toolbar share the existing panels.
// Never replace an active editor to switch between these navigation modes.
const macSidebar=(()=>{
  const enabled=desktop&&window.__rillMac===true;
  const actions=new Set(['mac-sidebar','mac-tree','mac-articles','mac-search','mac-outline','mac-outline-popover']);
  const contains=target=>enabled&&!!target.closest(
    '#workspace-panel,#outline-panel,#folder-search,#mac-open-sidebar,#mac-open-outline,#workspace,#outline');
  let last;
  if(enabled){
    document.addEventListener('focusin',event=>{
      const el=event.target;
      if(paper.contains(el)||el.matches('#stream-selection,#stream-grid-selection'))last=el;
    });
    resetHooks.push(()=>{last=null});
  }
  function restore(fallback){
    const el=enabled&&last?.isConnected?last:fallback;
    const range=enabled&&el?.selectionStart!=null?[el.selectionStart,el.selectionEnd,el.selectionDirection]:null;
    el?.focus({preventScroll:true});
    if(range)el.setSelectionRange(...range);
  }
  function beforeLayout(){
    if(!enabled)return;
    const pane=scrollPane.getBoundingClientRect(),field=active?.field;
    const top=()=>scrollPane.getBoundingClientRect().top;
    let anchor=field?.isConnected&&field.value.length<65536?field:null;
    let y=anchor?caretY(anchor)-pane.top:-1;
    const caret=y>=0&&y<=pane.height;
    if(!caret){
      anchor=document.elementFromPoint(pane.left+pane.width/2,pane.top+32)?.closest('#paper .block');
      if(!anchor)return;
      y=anchor.getBoundingClientRect().top-pane.top;
    }
    // Preserve a visible line across wrapping changes, also when closing
    // after the user has scrolled elsewhere with a pinned panel open.
    return ()=>{
      if(!anchor.isConnected||caret&&anchor!==active?.field)return;
      const delta=(caret?caretY(anchor):anchor.getBoundingClientRect().top)-top()-y;
      if(Math.abs(delta)>.5)scrollPane.scrollTop+=delta;
    };
  }
  function run(action){
    if(!enabled||!actions.has(action))return false;
    if(pageBusy||switching||composing||document.querySelector('dialog[open]')||streamInput.hold())return true;
    const narrow=matchMedia('(max-width:760px)').matches;
    if(action==='mac-outline'||action==='mac-outline-popover'){
      if(state.raw)notify('请先退出源码模式再使用大纲');
      else{
        if(narrow)workspaceCatalog.dismiss();
        sidebarOutline.present(action==='mac-outline');
      }
    }else{
      if(narrow&&action!=='mac-search')sidebarOutline.dismiss();
      workspaceCatalog.present(action);
    }
    return true;
  }
  return {enabled,run,restore,beforeLayout,contains};
})();
