// Store file capabilities only on the Markdown File objects from this pick.
// Merely opening or exporting a document never reads media bytes.
const workspaceMedia=new WeakMap();
async function localMediaFile(doc,path,kind){
  const files=workspaceMedia.get(doc);
  if(!files)return;
  const folder=doc.webkitRelativePath.split('/').slice(0,-1);
  const parts=path.replace(/^\.\//,'').split('/').map(decodePicturePath);
  if(parts.some(p=>!p||p.startsWith('.')||p.trim()!==p||/[\\/:?#\p{Cc}]/u.test(p)))return;
  const file=files.get(folder.concat(parts).join('/'));
  if(!file||file.size<12||file.size>64*1024*1024)return;
  const header=Array.from(new Uint8Array(await file.slice(0,12).arrayBuffer()));
  const type=call({op:'mediaKind',value:file.name.split('.').at(-1).toLowerCase(),header});
  if(type?.startsWith(kind+'/'))return file.slice(0,file.size,type);
}
function localMediaSources(host){
  const {mediaPath,mediaAlternatives}=host.dataset;
  if(!mediaPath)return [];
  if(!mediaAlternatives)return [mediaPath];
  try{
    const extra=JSON.parse(mediaAlternatives);
    if(Array.isArray(extra)&&extra.length<=7&&extra.every(path=>typeof path==='string'&&path))
      return [mediaPath,...extra];
  }catch{}
  return [];
}
function localMediaLabel(kind,path){
  return (kind==='video'?'视频':'音频')+' · '+path.split('/').at(-1);
}
// Only the Rust projection can opt into presentation settings. Never
// import attributes, scripts or autoplay from the original HTML.
function setLocalPlayback(player,host){
  player.controls=true;
  player.preload='metadata';
  player.autoplay=false;
  player.defaultMuted=player.muted=host.hasAttribute('data-player-muted');
  player.loop=host.hasAttribute('data-player-loop');
  if(player.localName!=='video')return;
  player.setAttribute('playsinline','');
  for(const key of ['width','height']){
    const size=host.getAttribute('data-player-'+key);
    if(/^[1-9]\d{0,4}$/.test(size)&&Number(size)<=16384)player.setAttribute(key,size);
  }
}

const localPlayer=(()=>{
  let epoch=0,pending=null,playing=null,monitor;
  const max=64*1024*1024;
  function stop(){
    if(pending){
      clearTimeout(pending.timer);pending.button.disabled=false;
      pending.button.textContent=pending.label;pending=null;
    }
    if(playing){
      const {element,button,url}=playing;
      playing=null;
      element.pause();element.removeAttribute('src');element.load();
      URL.revokeObjectURL(url);
      element.replaceWith(button);
    }
    monitor?.disconnect();
  }
  resetHooks.push(stop);
  function watch(host){
    monitor?.disconnect();
    monitor=new MutationObserver(()=>{if(!host.isConnected)stop()});
    monitor.observe(paper,{childList:true,subtree:true});
  }
  function fail(message){stop();notify(message||'媒体不可用，请核对文稿目录、格式与大小')}
  function display(button,kind,blob,path){
    if(!button.isConnected||!blob?.type.startsWith(kind+'/')||blob.size>max||blob.size<12)return fail();
    const url=URL.createObjectURL(blob);
    const element=document.createElement(kind);
    playing={element,button,url,blob,kind,path};
    setLocalPlayback(element,button.parentElement);
    element.setAttribute('aria-label',localMediaLabel(kind,path));
    element.onerror=()=>{if(playing?.element===element)fail('当前系统不能播放这份音视频')};
    element.src=url;button.replaceWith(element);
    element.focus({preventScroll:true});
  }
  function next(){
    const {id,path,offset}=pending;
    clearTimeout(pending.timer);
    pending.timer=setTimeout(()=>fail('读取音视频超时'),20000);
    try{send('localMedia',{id,offset,...(offset?{}:{path})})}catch{fail()}
  }
  function receive(info){
    if(!pending||info.id!==pending.id)return;
    const {button,kind,offset,parts,label,path}=pending;
    if(!button.isConnected)return stop();
    if(info.message)return fail(info.message);
    if(info.offset!==offset||!Number.isSafeInteger(info.size)||info.size>max||
       !info.mime?.startsWith(kind+'/')||!info.data||info.data.length>350000||
       offset&&(info.size!==pending.size||info.mime!==pending.mime))return fail();
    let bytes;
    try{bytes=readModule(info.data)}catch{return fail()}
    if(!bytes.length||offset+bytes.length>info.size)return fail();
    parts.push(bytes);pending.offset+=bytes.length;
    pending.mime=info.mime;pending.size=info.size;
    if(pending.offset===info.size){
      clearTimeout(pending.timer);pending=null;
      button.disabled=false;button.textContent=label;
      display(button,kind,new Blob(parts,{type:info.mime}),path);
    }else{
      button.textContent='正在读取 '+Math.floor(pending.offset*100/info.size)+'%';
      next();
    }
  }
  hooks.mount.push((node,block)=>{
    if(block.kind==='export'||!block.html?.includes('data-media='))return;
    for(const host of node.querySelectorAll('.local-media[data-media]')){
      const kind=host.dataset.media,paths=localMediaSources(host);
      if(!['audio','video'].includes(kind)||!paths.length)continue;
      const button=document.createElement('button');button.type='button';
      const label=paths.length>1?(kind==='video'?'载入视频':'载入音频'):'载入'+host.textContent;
      button.textContent=label;button.title='打开文稿目录内的音视频，最多 64 MiB';
      const edit=document.createElement('button');edit.type='button';edit.textContent='源码';
      edit.hidden=state.readOnly;
      edit.onclick=()=>{if(!state.readOnly&&!composing&&!pageBusy)draw(block.start+1)};
      host.replaceChildren(button,edit);
      let choice;
      if(paths.length>1){
        choice=document.createElement('select');
        choice.setAttribute('aria-label',kind==='video'?'视频来源':'音频来源');
        for(const path of paths)choice.add(new Option(path,path));
        choice.onchange=()=>{
          // Release this player's Blob or pending read, never another block.
          if(playing?.button===button||pending?.button===button)stop();
        };
        host.prepend(choice);
      }
      host.addEventListener('click',e=>e.stopPropagation());
      button.onclick=async()=>{
        if(composing||switching||pageBusy)return;
        const path=paths[choice?.selectedIndex??0];
        if(!path)return;
        stop();watch(host);
        if(!desktop){
          const request=pending={id:++epoch,button,label};
          button.disabled=true;
          let file;
          try{file=await localMediaFile(browserFile,path,kind)}catch{}
          if(pending!==request)return;
          pending=null;button.disabled=false;
          if(!file)return fail('请从含有本地音视频的已选文件夹打开文稿');
          return display(button,kind,file,path);
        }
        pending={id:++epoch,path,kind,parts:[],offset:0,button,label};
        button.disabled=true;next();
      };
    }
  });
  function loaded(){
    return playing?.element.isConnected&&playing.element.readyState>=1&&!playing.element.error?playing:null;
  }
  return {receive,loaded};
})();
