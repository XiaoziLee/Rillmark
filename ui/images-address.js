// Produce Markdown only. Even an HTTP(S) suggestion is never a browser src.
const picturePaths={prefix:false,encodeCopies:false,absolute:false};
const explicitPicturePreviews=new Set();
resetHooks.push(()=>explicitPicturePreviews.clear());
function absolutePicture(path){
  return desktop&&typeof path==='string'&&path.length<=4096&&
    /^(?:\/(?!\/)|[A-Za-z]:\/(?!\/))/.test(path)&&/\.(?:png|jpe?g|gif|webp)$/i.test(path)&&
    !/[\\?#<>"|\p{Cc}]/u.test(path)&&!path.includes('/.')&&!fileInfo.recovered&&!fileInfo.imported;
}
function picturePathChoices(panel){
  const row=document.createElement('section');
  row.className='theme-options';
  row.innerHTML='<span>图片路径</span>';
  for(const [id,label,tip] of [
    ['prefix','相对地址以 ./ 开头','只影响新插入的相对路径，保留网址、站点根路径和已有引用'],
    ['absolute','预览绝对路径','只读取已保存文稿所在目录及其子目录的图片，不读取任意磁盘位置'],
    ['encodeCopies','转义副本路径中的空格和括号','使用 %20、%28、%29，保留中文和图片说明']
  ]){
    if(id!=='prefix'&&!desktop)continue;
    const key='rillmark.images.'+id;
    const button=document.createElement('button');
    button.type='button';button.id='picture-'+id;button.textContent=label;button.title=tip;
    try{picturePaths[id]=localStorage.getItem(key)==='1'}catch{}
    const update=()=>button.setAttribute('aria-pressed',String(picturePaths[id]));
    button.onclick=()=>{
      picturePaths[id]=!picturePaths[id];update();
      if(id==='absolute'){
        explicitPicturePreviews.clear();
        imageView.rebind();
      }
      try{localStorage.setItem(key,picturePaths[id]?'1':'0')}catch{notify('仅本窗口生效')}
    };
    update();row.append(button);
  }
  panel.append(row);
}
function imageDestination(raw) {
  let path=raw.trim();
  if (!path || path.length>4096 || /[\\<>\p{Cc}]/u.test(path)) return;
  if (/^https?:\/\//i.test(path)) {
    try {
      const url=new URL(path);
      if (!url.hostname || url.username || url.password || /^https?:\/\/\//i.test(path)) return;
    } catch { return; }
  } else {
    if (!/\.(?:png|jpe?g|gif|webp)$/i.test(path) || path.startsWith('//')) return;
    const parent=pictureParent(path);
    const drive=picturePaths.absolute&&absolutePicture(path)&&/^[a-z]:\//i.test(path);
    const parts=(drive?path.slice(2):parent?.path??path).replace(/^(?:\.?\/)/,'').split('/');
    for (const part of parts) {
      let decoded;
      try { decoded=decodeURIComponent(part); } catch { return; }
      if (!decoded || decoded.startsWith('.') || /[\\/:?#\p{Cc}]/u.test(decoded)) return;
    }
    if(picturePaths.prefix&&!parent&&!drive&&!path.startsWith('/')&&!path.startsWith('./'))path='./'+path;
  }
  // Leave existing percent escapes and ordinary query delimiters intact.
  const encoded=path.replace(/[\s()"|]/gu,ch=>ch==='('?'%28':ch===')'?'%29':encodeURIComponent(ch))
    .replace(/&(?=(?:\w+|#\w+);)/g,'&amp;');
  if (encoded.length<=4096) return encoded;
}

// A fragment input contains the decoded cell, not a textarea with raw
// Markdown. Bind asynchronous dialogs and decodes to its exact range.
function imageInsertionTarget(){
  const owner=active,cell=owner?.fragmentCell,field=cell?.input??owner?.field;
  const original=state.text,file=fileInfo;
  const start=field?.selectionStart??0,end=field?.selectionEnd??0;
  const direction=field?.selectionDirection??'none';
  const current=()=>fileInfo===file&&active===owner&&state.text===original&&
    (!field||field.isConnected&&field.selectionStart===start&&field.selectionEnd===end);
  return {field,cell,start,end,direction,current};
}

function imageAddressTool(escapeAlt) {
  const mac=desktop&&window.__rillMac===true;
  const tool=button('#tools','图片地址',mac?'按地址插入图片 (⌃⌘I)':'按地址插入图片 (⌘/Ctrl + Shift + I)',open,'insert-image-link');
  let dialog;
  hooks.status.push(()=>{
    tool.disabled=pageBusy||state.readOnly;
    if (tool.disabled) dialog?.close();
  });
  pageReset.push(()=>dialog?.close());
  hooks.key.push((e,key,mod)=>{
    if(mac&&e.ctrlKey&&e.metaKey&&!e.shiftKey&&!e.altKey&&key==='i'){
      e.preventDefault();
      if(!e.repeat)executeEditorCommand('insert-image-link');
      return true;
    }
    if (!mod||!e.shiftKey||e.altKey||key!=='i') return false;
    e.preventDefault();
    if (!e.repeat) open(e);
    return true;
  });

  function open(event) {
    if (state.readOnly || pageBusy || switching || composing || document.querySelector('dialog[open]') ||
        streamSelection.rejectCommand()) return;
    const original=state.text;
    const {field,cell,start:a,end:b,direction,current}=imageInsertionTarget();
    const selected=field?.value.slice(a,b)||'';
    if (selected.length>4096 || /[\n\r]/.test(selected)) return notify('请先选中一行内的文字或图片地址');
    const chosen=imageDestination(selected);
    const box=dialog=document.createElement('dialog');
    box.id='image-address';
    box.setAttribute('aria-labelledby','image-address-title');
    box.innerHTML='<form autocomplete="off"><h3 id="image-address-title">按地址插入图片</h3>'+
      '<label>图片地址<input name="path" maxlength="4096" placeholder="./图片/示意图.png" '+
      'autofocus required spellcheck="false" autocapitalize="off" aria-describedby="image-address-info"></label>'+
      '<div id="image-address-info" role="status">可以填写相对路径或网址。网络图片不会自动加载。</div>'+
      '<label>替代文字<input name="alt" maxlength="4096" placeholder="图片无法显示时的说明"></label>'+
      '<label>标题<input name="caption" maxlength="4096" placeholder="可选"></label>'+
      '<div class="image-actions"><button type="button" name="cancel">取消</button>'+
      '<button type="submit">插入</button></div></form>';
    const form=box.querySelector('form');
    const {path,alt,caption,cancel}=form.elements;
    const info=box.querySelector('[role=status]');
    if (chosen) path.value=selected.trim();
    else alt.value=selected;
    function dismiss() {
      const restore=valid() && field;
      box.close();
      // Closing a native dialog may reset a blurred textarea's selection.
      if (restore) restore.setSelectionRange(a,b,direction);
    }
    cancel.onclick=dismiss;
    box.oncancel=e=>{e.preventDefault();dismiss();};
    box.onclose=()=>{
      if (dialog===box) dialog=null;
      box.remove();
    };
    function valid() {
      return box.open && dialog===box && current() &&
        !switching && !pageBusy && !state.readOnly && !composing;
    }
    let edited=false;
    path.oninput=()=>{
      edited=true;
      info.textContent=remotePictures.address(path.value.trim())?'插入后右键选择加载网络图片，正文只保留链接。':'网络图片只保留链接，不会自动下载。';
      path.removeAttribute('aria-invalid');
    };
    form.onsubmit=e=>{
      e.preventDefault();
      if (!valid()) {
        box.close();
        return notify('文档或选区已改变，请重新插入图片');
      }
      const dest=imageDestination(path.value);
      if (!dest) {
        path.setAttribute('aria-invalid','true');
        path.focus();
        info.textContent='请填写有效的 HTTP(S) 网址或 PNG、JPEG、GIF、WebP 相对路径。';
        return;
      }
      const title=caption.value?' "'+caption.value.replace(/[\\&"]/g,'\\$&')+'"':'';
      const value='!['+escapeAlt(alt.value).replace(/[\x60^]/g,'\\$&')+']('+dest+title+')';
      if (!state.large && new Blob([original,value]).size+4>2*1024*1024) {
        info.textContent='插入后文档将超过 2 MiB，请缩短图片说明。';
        return;
      }
      dismiss();
      if (cell) cell.command('insert',value);
      else if (mac&&active?.field){
        const start=active.start+a,pos=start+value.length;
        editCommands.record([start,active.start+b,direction],[pos,pos,'none'],()=>format('insert',value));
      }else if (active?.field) format('insert',value);
      else insertBlock(value,value.length);
    };
    document.body.append(box);
    box.showModal();
    if (chosen) alt.focus();
    // Never read on startup, regular paste, or scripted button activation.
    // A late permission response cannot change a typed or dismissed value.
    else if (event.isTrusted) {
      try {
        navigator.clipboard?.readText?.().then(text=>{
          if (!valid() || edited || path.value || !imageDestination(text)) return;
          path.value=text.trim();
          if (document.activeElement===path) path.select();
          info.textContent='地址来自剪贴板。网络图片只保留链接。';
        }).catch(()=>{});
      } catch { /* Clipboard access is optional in desktop WebViews. */ }
    }
  }
}
