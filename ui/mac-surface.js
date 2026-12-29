// AppKit supplies the document title, proxy icon and edited status. Keep
// the editable area free of duplicate controls until they are requested.
const macSurface=(()=>{
  const enabled=desktop&&window.__rillMac===true;
  if(!enabled)return {run:()=>false};
  document.body.classList.add('mac-writing');
  let view,exportPanel;
  const exports=new Map([
    ['mac-import','import-document'],['mac-pdf','print-options'],['mac-html','html-options'],
    ['mac-text','export-text'],['mac-plain-html','export-plain'],['mac-image','export-image'],
    ['mac-other','export-document'],['mac-presets','export-presets'],['mac-location','export-location'],
    ['mac-pandoc','pandoc-tool']
  ]);
  function applyView(action){
    if(!view)return false;
    const click=id=>view.querySelector('#'+id)?.click();
    switch(action){
      case 'mac-zoom-in':case 'mac-zoom-out':case 'mac-zoom-reset':case 'mac-zoom-gestures':
        click(action.slice(4));return true;
      case 'mac-system':click('appearance-system');return true;
      case 'mac-local-themes':click('local-themes');return true;
      case 'mac-white':case 'mac-paper':case 'mac-mint':
      case 'mac-ink':case 'mac-wood':case 'mac-ocean':{
        const palette=['mac-white','mac-paper','mac-mint'].includes(action)?'light':'dark';
        click('theme-'+palette+'-'+action.slice(4));
        click('appearance-'+palette);
        return true;
      }
      default:return false;
    }
  }
  function run(action){
    if(applyView(action))return true;
    if(typeof action==='string'&&action.startsWith('mac-convert-')){
      pandocDialog.chooseFormat(action.slice(12));
      return true;
    }
    if(exports.has(action)){
      if($('#export').disabled)return true;
      if(action==='mac-other'&&state.large){
        notify('大文稿可直接导出 HTML、图片、纯文本或打印为 PDF');return true;
      }
      const item=exportPanel.querySelector('#'+exports.get(action));
      item?.click();return true;
    }
    switch(action){
      case 'mac-toolbar':topBar.toggle();break;
      case 'mac-format-bar':statusBar.toggle();break;
      case 'mac-open-parent':workspaceCatalog.documentFolder();break;
      case 'mac-disk':diskChanges.check(true);break;
      case 'mac-word-count':$('#count').click();break;
      default:return typeof macSidebar!=='undefined'&&macSidebar.run(action);
    }
    return true;
  }
  hooks.start.push(()=>{
    const nav=document.createElement('nav');
    nav.id='mac-controls';nav.setAttribute('aria-label','文稿显示');
    function tool(id,label,shape,click){
      const b=document.createElement('button');
      b.type='button';b.id=id;b.title=label;b.setAttribute('aria-label',label);
      b.innerHTML='<svg aria-hidden="true" width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round">'+shape+'</svg>';
      b.onmousedown=e=>e.preventDefault();
      b.onclick=()=>{if(!composing&&!pageBusy&&!switching)click()};
      nav.append(b);return b;
    }
    const side=tool('mac-open-sidebar','切换侧栏','<rect x="1.75" y="3" width="16.5" height="14" rx="2.4"/><path d="M7 3v14M4 6h.7M4 9h.7"/>',
      ()=>{if(!run('mac-sidebar'))$('#workspace').click()});
    const outline=tool('mac-open-outline','大纲浮层','<path d="M3 5h1m3 0h10M3 10h1m3 0h7M3 15h1m3 0h10"/>',
      ()=>{if(!run('mac-outline-popover'))$('#outline').click()});
    const code=tool('mac-open-source','源码模式 (⌘/)','<path d="m6 5-4.5 5L6 15m8-10 4.5 5-4.5 5M12 3l-4 14"/>',
      ()=>$('#source').click());
    tool('mac-show-format','显示格式栏 (F6)','<path d="M3 15 7 4l4 11M4.5 11h5M17 15V9m0 3a3 3 0 1 1-6 0 3 3 0 1 1 6 0"/>',
      ()=>statusBar.peek());
    const sync=()=>{
      for(const [b,original,attr] of [[side,'workspace','aria-expanded'],[outline,'outline','aria-expanded'],[code,'source','aria-pressed']]){
        const item=document.getElementById(original);
        if(!item)continue;
        b.disabled=item.disabled;
        b.setAttribute('aria-pressed',String(item.getAttribute(attr)==='true'));
      }
    };
    const observer=new MutationObserver(sync);
    observer.observe($('body>header'),{subtree:true,attributes:true,attributeFilter:['aria-expanded','aria-pressed','disabled']});
    $('body>footer').prepend(nav);
    queueMicrotask(sync);
  });
  return {run,bind:panel=>{view=panel},bindExport:panel=>{exportPanel=panel}};
})();
