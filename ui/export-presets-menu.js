// A shortcut to the actual settings form. Nothing in local storage can
// initiate an export, choose a file or bypass confirmation.
function chooseExportPreset(runImage,run){
  if(pageBusy||switching||composing||document.querySelector('dialog[open]'))return;
  const owner=fileInfo,large=state.large;
  const box=document.createElement('dialog');
  box.id='export-presets-menu';
  box.className='export-settings';
  box.setAttribute('aria-labelledby','export-presets-title');
  box.innerHTML='<h3 id="export-presets-title">导出预设</h3>'+
    '<input type="search" aria-label="查找导出预设" placeholder="按名称或格式查找" autocomplete="off">'+
    '<p role="status"></p><div class="preset-groups"></div>'+
    '<div class="export-actions"><button type="button">取消</button></div>';
  const search=box.querySelector('input'),notice=box.querySelector('[role=status]');
  const list=box.querySelector('.preset-groups');
  const groups=[
    ['网页 HTML',htmlExportOptions.presets(),request=>htmlExportOptions.edit(request,run)],
    ['打印与 PDF',printExportOptions.presets(),request=>printExportOptions.edit(request,run)],
    ['图片',documentImageExport.presets(),request=>documentImageExport.edit(runImage,request)]
  ];
  if(desktop&&!large)groups.push(['更多格式 (Pandoc)',pandocDialog.presets(),pandocDialog.write]);
  const normalize=s=>s.normalize('NFC').toLowerCase();
  function render(message){
    list.replaceChildren();
    const query=normalize(search.value.trim());
    let count=0,unavailable=false;
    for(const [label,book,open] of groups){
      let snapshot;
      try{snapshot=book.snapshot()}catch{unavailable=true;continue}
      const {items,raw}=snapshot;
      const group=document.createElement('section');
      group.dataset.kind=book.kind;
      const heading=document.createElement('h4');
      heading.textContent=label;
      group.append(heading);
      const action=(index,title)=>{
        const button=document.createElement('button');
        button.type='button';
        button.textContent=title;
        button.onclick=()=>{
          if(!box.open||pageBusy||switching||composing||owner!==fileInfo||large!==state.large)return;
          // A stale index must not select a different preset after a reorder.
          if(index>=0){
            let same=false;
            try{same=book.snapshot().raw===raw}catch{}
            if(!same){render('预设已在其他窗口更新，请重新选择。');search.focus();return}
          }
          box.close();
          open({kind:book.kind,index,raw});
        };
        return button;
      };
      const create=action(-1,'新建…');
      create.setAttribute('aria-label','新建'+label+'预设');
      heading.append(create);
      let matches=0;
      for(const [index,item] of items.entries()){
        const format=book.kind==='image'?item.settings.format:item.format;
        if(!normalize([label,item.name,format].join(' ')).includes(query))continue;
        const button=action(index,item.name);
        const tag=document.createElement('span');
        tag.textContent=format.toUpperCase();
        button.append(tag);
        group.append(button);
        matches++;count++;
      }
      if(!query||matches)list.append(group);
    }
    notice.textContent=unavailable?'无法读取本机预设，仍可在导出菜单选择格式。':
      message||(count?'选择预设后可检查并调整设置。':
        query?'未找到匹配的预设。':'点击「新建」打开对应设置，调整后填写名称并点击「新增」。');
  }
  search.oninput=()=>render();
  search.onkeydown=e=>{
    if(e.isComposing||!['Enter','ArrowDown'].includes(e.key))return;
    e.preventDefault();
    const first=list.querySelector('section > button');
    if(e.key==='Enter')first?.click();
    else first?.focus();
  };
  box.querySelector('.export-actions button').onclick=()=>box.close();
  const reset=()=>box.close();
  resetHooks.push(reset);
  box.onclose=()=>{
    const index=resetHooks.indexOf(reset);
    if(index!==-1)resetHooks.splice(index,1);
    box.remove();
  };
  render();
  document.body.append(box);
  box.showModal();
}
