// Filtering is a view preference. Never remove entries from the catalog:
// relative links and an already open draft must keep their file identities.
function folderVisibility(order,catalog,changed){
  const storage='rillmark.folderExclusions';
  let rules='',hideText=false,showPictures=false,showOther=false,cached=new WeakMap();
  function validate(value){
    call({op:'pathFilter',text:value,paths:[]});
  }
  try{
    const data=JSON.parse(localStorage.getItem(storage));
    if(typeof data?.rules==='string'){
      validate(data.rules);rules=data.rules;hideText=data.hideText===true;showPictures=data.showPictures===true;
      showOther=data.showOther===true;
    }
  }catch{}
  const button=document.createElement('button');
  button.id='workspace-exclude';button.type='button';
  button.setAttribute('aria-label','文件显示规则');
  button.innerHTML='<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 4h16l-6 7v5l-4 1v-6Z"/></svg>';
  function update(){
    const hidden=catalog.root()?.showHidden,active=!!rules||hideText||showPictures||showOther||!!hidden;
    button.setAttribute('aria-pressed',String(active));
    button.title=hidden?'本次已显示隐藏文稿，点按修改规则':active?'正在过滤文件，点按修改规则':'文件显示规则';
  }
  update();order.row.append(button);
  button.onclick=()=>{
    const owner=catalog.root();
    if(!owner)return;
    const box=document.createElement('dialog');box.id='folder-visibility';
    box.setAttribute('aria-labelledby','visibility-label');
    box.innerHTML='<form><strong id="visibility-label">文件显示规则</strong>'+
      '<label><input type="checkbox"> 隐藏 .txt 文稿</label>'+
      '<label>文件树里的图片<select id="workspace-pictures"><option value="hide">不显示</option><option value="show">显示 PNG、JPEG、GIF 和 WebP</option></select></label>'+
      '<small>点按图片可预览或插入相对引用，也可以直接拖到正文。文章列表和正文搜索只处理文稿。</small>'+
      '<label>其他文件<select id="workspace-other"><option value="hide">不显示</option><option value="show">在文件树中显示</option></select></label>'+
      '<small>每个文件夹最多显示 1,024 个其他文件。只列出非隐藏文件的名称和日期，可复制相对路径，不打开内容。</small>'+
      '<label>隐藏文件夹与文稿<select id="workspace-hidden"><option value="hide">保持隐藏</option><option value="show">仅本次打开时显示</option></select></label>'+
      '<small>仅对本次选定的文件夹生效，重新打开后恢复隐藏。'+
      (desktop?'显示前需要确认。':'只能显示浏览器提供的点号开头项。')+'</small>'+
      '<label>排除路径，每行一条规则<textarea maxlength="4096" spellcheck="false" placeholder="草稿/**&#10;**/旧版/&#10;临时?.md"></textarea></label>'+
      '<small>* 匹配名称中的任意文字，? 匹配一个字符，** 匹配多级目录。规则用于所有工作区的文件树、列表、快速打开和正文搜索。已打开的文稿和链接仍可使用。</small>'+
      '<output role="status"></output><div><button type="button">清空</button>'+
      '<button type="button">取消</button><button type="submit">应用</button></div></form>';
    const field=box.querySelector('textarea'),check=box.querySelector('input');
    const hidden=box.querySelector('#workspace-hidden');
    const pictures=box.querySelector('#workspace-pictures');
    const other=box.querySelector('#workspace-other');
    other.value=showOther?'show':'hide';
    pictures.value=showPictures?'show':'hide';
    hidden.value=owner.showHidden?'show':'hide';
    field.value=rules;check.checked=hideText;
    const [clear,cancel]=box.querySelectorAll('button');
    clear.onclick=()=>{check.checked=false;field.value='';hidden.value=pictures.value=other.value='hide';field.focus()};
    cancel.onclick=()=>box.close();
    box.onsubmit=e=>{
      e.preventDefault();
      if(owner!==catalog.root()){box.close();notify('文件夹已更改，请重新设置');return}
      const next=field.value.trim().normalize();
      try{validate(next)}catch(err){box.querySelector('output').textContent=err.message;field.focus();return}
      rules=next;hideText=check.checked;showPictures=pictures.value==='show';cached=new WeakMap();
      showOther=other.value==='show';
      try{localStorage.setItem(storage,JSON.stringify({rules,hideText,showPictures:showPictures||undefined,showOther:showOther||undefined}))}catch{notify('过滤规则仅在本窗口生效')}
      box.close();update();changed(hidden.value==='show');
    };
    box.onclose=()=>box.remove();
    document.body.append(box);box.showModal();field.focus();
  };
  function shown(items,prefix){
    if(!rules&&!hideText)return items;
    const unknown=[],paths=[];
    for(const item of items){
      const path=prefix+item.name+(item.folder?'/':'');
      if(cached.get(item)?.path===path)continue;
      unknown.push({item,path});paths.push(path.normalize());
    }
    if(unknown.length){
      const skip=rules?call({op:'pathFilter',text:rules,paths}):[];
      unknown.forEach(({item,path},i)=>cached.set(item,{path,
        visible:!skip[i]&&!(hideText&&!item.folder&&/\.txt$/i.test(item.name))}));
    }
    return items.filter(item=>cached.get(item).visible);
  }
  return {button,shown,update,get pictures(){return showPictures},get other(){return showOther}};
}
