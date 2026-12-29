// Move the actual controls into a modal. Keep order and existing handlers,
// including feature-specific validation and the syntax sync subscriptions.
function preferencesDialog(panel,close){
  const open=document.createElement('button');
  open.type='button';open.id='preferences-open';
  open.innerHTML='全部设置…<kbd>⌘ / Ctrl ,</kbd>';
  panel.querySelector('#hide-statusbar')?.after(open);
  if(!open.parentNode)panel.querySelector('#typewriter-pointer').after(open);
  const dialog=document.createElement('dialog');
  dialog.id='preferences';dialog.setAttribute('aria-labelledby','preferences-heading');
  dialog.innerHTML='<div class="pref-bar"><strong id="preferences-heading">设置</strong>'+
    '<input type="search" aria-label="搜索设置" placeholder="搜索设置" autofocus>'+
    '<button type="button" id="pref-done">完成</button></div>'+
    '<nav aria-label="设置分类"></nav><div class="pref-content">'+
    '<div class="pref-empty" role="status" hidden>没有匹配的设置</div></div>';
  const field=dialog.querySelector('input'),nav=dialog.querySelector('nav');
  const body=dialog.querySelector('.pref-content'),empty=body.firstElementChild;
  const groups=new Map();
  let original,category='通用';
  for(const name of ['通用','文件','编辑器','图片','Markdown','导出','外观']){
    const button=document.createElement('button');
    button.type='button';button.textContent=name;
    const section=document.createElement('div');
    section.className='pref-group';section.setAttribute('role','group');
    section.setAttribute('aria-label',name);
    const heading=document.createElement('strong');
    heading.textContent=name;section.append(heading);
    groups.set(name,{button,section});
    button.onclick=()=>{category=name;field.value='';render()};
    nav.append(button);body.append(section);
  }
  function group(row){
    if(row.matches('#autosave-options,#new-line-ending'))return '文件';
    if(row.matches('#spelling-options,#shortcuts,#show-selection,#clipboard-markdown,#smart-tab')||
        row.querySelector('#pair-bracket'))return '编辑器';
    if(row.querySelector('#picture-prefix,#copy-images-on-insert'))return '图片';
    if(row.id==='syntax-review'||row.querySelector('#syntax-alerts,#syntax-foldBreaks'))return 'Markdown';
    if(row.matches('#local-themes,.theme-options,#zoom-options'))return '外观';
    return '通用';
  }
  function render(){
    const query=field.value.trim().toLowerCase();
    let matches=0;
    for(const [name,{button,section}] of groups){
      button.setAttribute('aria-pressed',String(!query&&category===name));
      let visible=false;
      for(const row of Array.from(section.children).slice(1)){
        const items=Array.from(row.querySelectorAll('button,select'));
        const labels=items.map(x=>x.title+' '+(x.ariaLabel||'')).join(' ');
        const text=[name,row.textContent,row.title,labels].join(' ').toLowerCase();
        const match=query?text.includes(query):category===name;
        row.classList.toggle('pref-filtered',!match);
        if(match&&!row.hidden)visible=true;
        if(row.matches('#smart-tab')||row.matches('.theme-options')&&row.querySelector('#syntax-alerts,#syntax-foldBreaks,#pair-bracket')){
          const filter=query&&items.some(item=>[item.textContent,item.title].join(' ').toLowerCase().includes(query));
          for(const item of items)item.classList.toggle('pref-filtered',
            !!filter&&![item.textContent,item.title].join(' ').toLowerCase().includes(query));
        }
      }
      section.hidden=!visible;
      if(visible)matches++;
    }
    empty.hidden=matches!==0;
    body.scrollTop=0;
  }
  function exportChoices(){
    for(const [name,handler] of [
      ['HTML 导出设置…',htmlExportOptions.edit],
      ['打印与 PDF 设置…',printExportOptions.edit],
      ...(desktop?[['导出位置与结果…',exportLocation.edit],['Pandoc 安装位置…',pandocTool.edit]]:[])
    ]){
      const button=document.createElement('button');
      button.type='button';button.textContent=name;
      button.onclick=()=>{close(true);handler()};
      groups.get('导出').section.append(button);
    }
  }
  exportChoices();
  const math=mathPreferences.group();
  groups.get('Markdown').section.append(math.row);
  function show(){
    if(dialog.open||!panel.isConnected||composing||pageBusy||switching||$('dialog[open]'))return;
    original=Array.from(panel.children);
    for(const row of original)if(row!==open)groups.get(group(row)).section.append(row);
    panel.classList.add('pref-open');
    panel.append(dialog);
    math.refresh();
    field.value='';render();dialog.showModal();field.focus();
  }
  function restore(){
    if(!original)return;
    if(dialog.open)dialog.close();
    dialog.remove();
    for(const item of dialog.querySelectorAll('.pref-filtered'))item.classList.remove('pref-filtered');
    panel.replaceChildren(...original);
    panel.classList.remove('pref-open');
    original=null;
  }
  // These controls open their own dialog or need the editor selection.
  // Restore focus before dispatch reaches their existing click handlers.
  dialog.addEventListener('click',event=>{
    if(event.target.closest('#syntax-review,#local-themes,#proof-open,#spell-word,#phrases-open,#fullscreen,'+
        '#collect-images,#move-images,#convert-picture-paths,#copy-images-absolute'))close(true);
  },true);
  field.oninput=render;
  dialog.querySelector('#pref-done').onclick=()=>close(true);
  dialog.oncancel=e=>{e.preventDefault();close(true)};
  dialog.onkeydown=e=>{
    e.stopPropagation();
    if(e.isComposing||e.keyCode===229)return;
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'){
      e.preventDefault();field.select();
    }
    if(e.key==='Escape'){
      e.preventDefault();
      if(field.value){field.value='';render();field.focus()}
      else close(true);
    }
  };
  open.onclick=show;
  return {show,restore,active:()=>!!original};
}
