// These rows have no document keys. Use the image reader of the opened
// manuscript for a preview, exactly as for a hand-written inline reference.
function treePictureReference(item,parts,levels,root,origin){
  if(parts.at(-1)!==item.name||!/\.(png|jpe?g|gif|webp)$/i.test(item.name)||
    parts.some(name=>!name||name.startsWith('.')||/[ .]$|[\\/:<>\p{Cc}]/u.test(name)||levels&&/[?#]/.test(name))){
    notify('图片路径不适用于当前文稿，请调整名称');return;
  }
  const path=('../'.repeat(levels)||'./')+parts.join('/');
  if(path.length>4096){notify('图片路径过长');return}
  const label=item.name.replace(/\.[^.]+$/,'').replace(/[\\[\]_*~`<>&$!^=|]/g,'\\$&');
  const text='!['+label+'](<'+path.replace(/&/g,'&amp;')+'>)';
  // Verify that punctuation and entities will resolve to the selected file.
  const markup=document.createElement('template');
  markup.innerHTML=call({op:'render',text,inline:state.inline}).map(row=>row.html).join('');
  const pictures=markup.content.querySelectorAll('img[data-path]');
  if(pictures.length!==1||pictures[0].dataset.path!==path){
    notify('当前图片名称无法无损写入 Markdown');return;
  }
  return {root,origin,text,path};
}

function treePicturePreview(prepare,insert,writable,catalog){
  let panel;
  const close=()=>{
    if(!panel)return;
    const box=panel;panel=null;
    box.close();box.remove();
  };
  resetHooks.push(close);
  return async(item,path,node)=>{
    if(!node.isConnected||panel||switching||composing||pageBusy)return;
    const ref=prepare(item,path);
    if(!ref)return;
    const box=panel=document.createElement('dialog');
    box.id='workspace-picture';
    box.setAttribute('aria-labelledby','workspace-picture-name');
    box.innerHTML='<strong id="workspace-picture-name"></strong><small dir="auto"></small>'+
      '<output role="status">读取预览…</output><div><button autofocus>关闭</button>'+
      '<button>复制 Markdown</button><button>插入图片</button></div>';
    box.querySelector('strong').textContent=item.name;
    box.querySelector('small').textContent=ref.path;
    const status=box.querySelector('output'),[dismiss,copy,add]=box.querySelectorAll('button');
    const valid=()=>panel===box&&node.isConnected&&ref.root===catalog.root()&&catalog.current(ref.origin);
    dismiss.onclick=close;
    box.oncancel=e=>{e.preventDefault();close()};
    box.onclose=()=>{if(panel===box)close()};
    copy.onclick=()=>{if(valid())copyAs('markdown',ref.text);close()};
    add.disabled=!writable();
    add.onclick=()=>{const ok=valid()&&writable();close();if(ok)insert(ref)};
    document.body.append(box);box.showModal();
    try{
      const data=await imageView.resolve(ref.path);
      if(!valid()){if(panel===box)close();return}
      const img=new Image();
      img.src=data;img.alt=item.name;img.draggable=false;
      status.replaceChildren(img);
    }catch{
      if(valid())status.textContent='暂时无法显示图片，请检查内容、路径和文件大小（最大 8 MiB）';
    }
  };
}
