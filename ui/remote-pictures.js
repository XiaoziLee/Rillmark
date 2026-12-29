// Opening, editing, rendering and exporting text never initiate a request.
// A reviewed response lives in the current document only. Image elements
// receive validated data URLs, never remote URLs or active formats.
const remotePictures=(()=>{
  const max=8*1024*1024,cache=new Map();
  let total=0,dialog;
  function address(path){
    if(!path||path.length>4096||!/^https:\/\/[^/]/i.test(path)||/[\s\\\p{Cc}\p{Cf}]/u.test(path))return;
    let url;
    try{url=new URL(path)}catch{return}
    if(url.protocol!=='https:'||url.username||url.password||url.port||
       !/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]+$/i.test(url.hostname)||
       /(?:^|\.)(?:localhost|local|internal|lan|home|arpa|onion)$/i.test(url.hostname))return;
    url.hash='';
    return url;
  }
  const cached=path=>cache.get(path);
  function forget(path){
    total-=cache.get(path)?.length||0;
    cache.delete(path);
    imageView.refreshRemote(path);
  }
  function signature(bytes){
    const head=String.fromCharCode(...bytes.slice(0,12));
    if(head.startsWith('\x89PNG\r\n\x1a\n'))return 'image/png';
    if(head.startsWith('\xff\xd8\xff'))return 'image/jpeg';
    if(/^GIF8[79]a/.test(head))return 'image/gif';
    if(/^RIFF....WEBP/s.test(head))return 'image/webp';
  }
  async function read(path,signal){
    const url=address(path);
    if(!url)throw Error('仅支持标准 HTTPS 图片地址');
    let response;
    try{
      response=await fetch(url.href,{credentials:'omit',referrerPolicy:'no-referrer',
        cache:'no-store',mode:'cors',redirect:'error',signal});
    }catch{
      signal.throwIfAborted?.();
      throw Error('无法读取图片。请检查网络、跨域授权和重定向。');
    }
    const type=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    const reader=response.body?.getReader();
    const chunks=[];
    let size=0;
    try{
      if(!reader||response.status!==200||response.redirected)throw Error('图片服务未返回完整内容');
      if(!/^image\/(?:jpeg|png|gif|webp)$/.test(type))throw Error('只接受 PNG、JPEG、GIF 或 WebP');
      if(Number(response.headers.get('content-length'))>max)throw Error('图片超过 8 MiB');
      while(true){
        const {value,done}=await reader.read();
        if(done)break;
        size+=value.byteLength;
        if(size>max)throw Error('图片超过 8 MiB');
        chunks.push(value);
      }
    }finally{await reader?.cancel().catch(()=>{})}
    const blob=new Blob(chunks,{type});
    if(signature(new Uint8Array(await blob.slice(0,12).arrayBuffer()))!==type)
      throw Error('图片类型与文件内容不一致');
    const data=await new Promise((resolve,reject)=>{
      const file=new FileReader();
      file.onload=()=>resolve(file.result);
      file.onerror=file.onabort=()=>reject(Error('无法读取图片'));
      file.readAsDataURL(blob);
    });
    const img=new Image();
    img.src=data;
    try{await img.decode()}catch{throw Error('无法解码图片')}
    if(!img.naturalWidth||img.naturalWidth*img.naturalHeight>24000000)throw Error('图片尺寸无效或超过 2400 万像素');
    if(signal.aborted)throw Error('已停止');
    return data;
  }
  async function download(path,signal){
    const task=new AbortController();
    const stop=()=>task.abort();
    if(signal.aborted)throw Error('已停止');
    signal.addEventListener('abort',stop,{once:true});
    const timeout=setTimeout(stop,15000);
    try{return await read(path,task.signal)}
    catch(error){if(task.signal.aborted)throw Error(signal.aborted?'已停止':'加载超时');throw error}
    finally{clearTimeout(timeout);signal.removeEventListener('abort',stop)}
  }
  function review(path,valid){
    const url=address(path);
    if(!url||dialog||!valid())return;
    const box=dialog=document.createElement('dialog'),task=new AbortController();
    box.id='remote-picture';box.setAttribute('aria-label','加载网络图片');
    box.innerHTML='<strong></strong><p dir="ltr"></p>'+
      '<small>确认后将请求上面的网址，站点会看到你的 IP 地址。不附带 Cookie，拒绝跳转。预览只保留在当前文稿，打印和嵌入图片的 HTML 导出会使用当前预览。</small>'+
      '<output role="status"></output><div><button autofocus>取消</button><button>加载图片</button></div>';
    box.querySelector('strong').textContent='从 '+url.hostname+' 加载图片';
    box.querySelector('p').textContent=url.href;
    const [cancel,load]=box.querySelectorAll('button'),message=box.querySelector('output');
    function finish(){
      task.abort();
      if(dialog===box)dialog=null;
      box.close();box.remove();
    }
    cancel.onclick=finish;
    box.oncancel=e=>{e.preventDefault();finish()};
    box.onclose=()=>{if(dialog===box)finish()};
    load.onclick=async e=>{
      if(!e.isTrusted||load.disabled||!box.open)return;
      if(!valid())return finish();
      load.disabled=true;message.textContent='正在读取…';
      try{
        const data=await download(path,task.signal);
        if(task.signal.aborted||!valid()||!box.open)return finish();
        if(cache.size>=32||total+data.length>32*1024*1024)throw Error('预览已满，请先隐藏其他网络图片');
        cache.set(path,data);total+=data.length;
        finish();imageView.refreshRemote(path);
      }catch(error){
        if(!task.signal.aborted){message.textContent=error.message;load.disabled=false}
      }
    };
    document.body.append(box);box.showModal();
  }
  hooks.start.push(()=>pageReset.push(()=>{
    dialog?.querySelector('button').click();
    cache.clear();total=0;
  }));
  return {address,cached,forget,review,download};
})();
