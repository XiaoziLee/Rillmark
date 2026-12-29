// Package the exact Blob that was decoded on demand. Never fetch a path,
// replay the player, or remember permission in an export preset.
function mediaExportProjection(item,src){
  let added=false;
  function project(root){
    for(const block of root.querySelectorAll('.local-media[data-media-path]')){
      if(block.dataset.media!==item.kind||!localMediaSources(block).includes(item.path))continue;
      const label=localMediaLabel(item.kind,item.path);
      if(added){
        const link=document.createElement('a');
        link.setAttribute('href','#rm-included-media');
        link.textContent=label;
        block.replaceWith(link);
        continue;
      }
      const player=document.createElement(item.kind);
      player.id='rm-included-media';
      setLocalPlayback(player,block);
      player.setAttribute('aria-label',label);
      player.textContent=label;
      player.setAttribute('src',src);
      block.replaceWith(player);added=true;
    }
  }
  function finish(){
    if(!added)throw Error('未找到匹配的音视频，请重新载入后再导出');
  }
  return {project,finish};
}
function chooseExportMedia(run){
  const item=localPlayer.loaded(),owner=fileInfo,text=state.text;
  if(!item||pageBusy||switching||composing||$('dialog[open]'))return;
  const file=item.blob;
  if(file.size>16*1024*1024)return notify('嵌入网页的单份音视频最多 16 MiB');
  if(!/^(audio|video)\/[a-zA-Z0-9+.-]+$/.test(file.type))return notify('无法嵌入当前格式');
  const panel=document.createElement('dialog');
  panel.id='media-export';panel.setAttribute('aria-labelledby','media-export-title');
  panel.innerHTML='<strong id="media-export-title">导出含音视频的网页</strong>'+
    '<p></p><small>将这份已载入的本地文件完整复制到 HTML，收到网页的人也可以播放和提取它。其他音视频仅保留名称。网页不会自动播放。</small>'+
    '<div><button autofocus>取消</button><button>嵌入并导出</button></div>';
  const [cancel,accept]=panel.querySelectorAll('button');
  panel.querySelector('p').textContent=item.element.getAttribute('aria-label')+' · '+Math.ceil(file.size/1024)+' KiB';
  const reader=new FileReader();
  function close(){
    panel.close();panel.remove();
    if(reader.readyState===1)reader.abort();
  }
  cancel.onclick=close;
  panel.oncancel=e=>{e.preventDefault();close()};
  panel.onkeydown=e=>e.stopPropagation();
  accept.onclick=()=>{
    accept.disabled=true;
    reader.onerror=()=>{close();notify('无法读取已载入的音视频')};
    reader.onload=()=>{
      if(!panel.open)return;
      close();
      if(localPlayer.loaded()!==item||owner!==fileInfo||text!==state.text||pageBusy||switching||composing)
        return notify('文稿或播放器已改变，请重新导出');
      if(!reader.result.startsWith('data:'+file.type+';base64,'))return notify('音视频编码不匹配');
      run(mediaExportProjection(item,reader.result));
    };
    reader.readAsDataURL(file);
  };
  document.body.append(panel);panel.showModal();
}
hooks.start.push(()=>resetHooks.push(()=>$('#media-export button')?.click()));
