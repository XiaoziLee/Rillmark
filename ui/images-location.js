// This command changes one parsed reference, never the file. A separate
// confirmation prevents writing a home directory into a document by surprise.
const pictureLocation=(()=>{
  let serial=0,pending;
  function close(){
    if(!pending)return;
    const {view,timer,cancel}=pending;
    pending=null;clearTimeout(timer);
    if(cancel)return cancel();
    view.close();view.remove();
  }
  resetHooks.push(close);
  hooks.start.push(()=>pageChanged.push(close));
  function available(path){
    if(!desktop||!documentId||fileInfo.recovered||fileInfo.imported||path.length>4096||
       currentImageRoot()||!/\.(png|jpe?g|gif|webp)$/i.test(path))return false;
    return absolutePicture(path)||!/^(?:\/|\.\.\/)|[:\\?#<>|\p{Cc}]/u.test(path);
  }
  // A batch and a single-image dialog share the same document-scoped
  // serial numbers. Cancelling a batch wakes its pending read immediately.
  function lookup(path,view){
    if(pending||!available(path))return Promise.resolve({});
    return new Promise(resolve=>{
      const id=++serial;
      const timer=setTimeout(()=>receive({id,message:'核对超时'}),8000);
      pending={id,view,timer,cancel:()=>resolve({}),show(info){pending=null;resolve(info)}};
      try{send('image',{locationId:id,path})}catch{receive({id,message:'读取失败'})}
    });
  }
  function stop(view){
    if(pending?.view===view)close();
  }
  function destination(info,absolute){
    const path=absolute?info.absolute:info.relative;
    if(typeof path!=='string'||!path||path.length>4096||absolute!==absolutePicture(path)||
       !absolute&&!path.startsWith('./')||/[\p{Cc}<>"\\|]/u.test(path))return;
    return path;
  }
  function convert(path,start,raw){
    if(!available(path)||state.readOnly||switching||pageBusy||composing||pendingSave!==null||
       document.querySelector('dialog[open]'))return;
    const absolute=!absolutePicture(path),owner=fileInfo,doc=documentId,source=state.text,base=imageView.base;
    const view=document.createElement('dialog'),id=++serial;
    view.id='picture-path-change';view.setAttribute('aria-label','转换本地图片路径');
    view.innerHTML='<strong></strong><output>正在核对本地图片…</output><small></small>'+
      '<div><button type="button" autofocus>取消</button><button type="button" disabled>转换此处引用</button></div>';
    view.querySelector('strong').textContent=absolute?'改用绝对路径':'改用相对路径';
    const [cancel,accept]=view.querySelectorAll('button'),note=view.querySelector('output');
    view.querySelector('small').textContent=absolute?
      '绝对路径会将本机目录写入文稿，分享时可能透露用户名。只修改此处引用，原文件保留。本次打开期间可以预览此路径。':
      '只修改此处引用。保留原图、标题、尺寸和其他引用。';
    cancel.onclick=close;
    view.oncancel=e=>{e.preventDefault();close()};
    view.onkeydown=e=>e.stopPropagation();
    const current=()=>view.open&&fileInfo===owner&&documentId===doc&&imageView.base===base&&
      !switching&&!pageBusy&&!composing&&!state.readOnly&&pendingSave===null&&state.text===source&&
      source.slice(start,start+raw.length)===raw;
    function show(info){
      if(!current()){close();return notify('文稿已切换，请重新选择图片')}
      const nextPath=destination(info,absolute);
      if(!nextPath){
        note.textContent=info.message||'图片地址无法转换';return;
      }
      const next=rewrittenPicture(raw,nextPath);
      if(!next||next===raw){note.textContent='请在源码中调整此处引用';return}
      if(!state.large&&new Blob([source.slice(0,start),next,source.slice(start+raw.length)]).size+4>LIMIT){
        note.textContent='转换后文稿将超过 2 MiB';return;
      }
      note.textContent=nextPath;accept.disabled=false;
      accept.onclick=()=>{
        const valid=current();close();
        if(!valid)return notify('文稿已变化，未修改引用');
        if(absolute)explicitPicturePreviews.add(nextPath);
        replaceRange(start,start+raw.length,next);
        draw();
        notify('已转换图片地址，可撤销');
      };
    }
    document.body.append(view);view.showModal();
    const timer=setTimeout(()=>receive({id,message:'读取超时，请重试'}),8000);
    pending={id,view,timer,show};
    try{send('image',{locationId:id,path})}catch{receive({id,message:'请求失败，请重试'})}
  }
  function receive(info){
    if(!pending||!pending.id||pending.id!==info.id)return;
    clearTimeout(pending.timer);
    pending.id=null;
    pending.show(info);
  }
  return {available,convert,receive,lookup,stop,destination};
})();
