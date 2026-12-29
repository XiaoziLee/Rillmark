// A confirmed disk operation and its source rewrite share an undo entry.
// The host retains the file identity and old path. Replay uses a token only.
const pictureMoves=(()=>{
  let serial=0,pending=null;
  function clear(){
    if(!pending)return;
    const {box}=pending;pending=null;
    box.close();box.remove();
  }
  resetHooks.push(clear);
  function receive(info){
    if(!pending?.id||pending.id!==info.id)return;
    const {box,owner,source,apply,replay,copied}=pending;
    const valid=box.open&&fileInfo===owner&&state.text===source&&!state.readOnly;
    clear();
    const note=copied?'，已保留 '+copied+' 份副本':'';
    if(info.cancelled){if(copied)notify('已取消移动'+note);return}
    if(!info.token&&!info.trashed){
      const message=info.message||'未完成文件操作';
      if(valid&&replay)return offerTextOnly(owner,source,replay,message);
      return notify(message+note);
    }
    if(!valid)return notify('磁盘上的图片已改变，文稿已切换，请核对引用');
    imageView.reset(true);
    apply(info.token);
  }
  // Keep history usable when a moved file was changed elsewhere or its
  // receipt expired. Never downgrade a cancellation or a successful move.
  function offerTextOnly(owner,source,{commit,back},message){
    const box=document.createElement('dialog');
    box.id='picture-recovery';box.setAttribute('aria-label','图片文件操作未完成');
    box.innerHTML='<form><strong>图片文件操作未完成</strong><span></span>'+
      '<small>可保留现状，处理文件后再试。若只改正文，这条记录今后的撤销和重做都不会再移动图片，引用可能失效。</small>'+
      '<div><button type="button" autofocus>取消</button><button type="button"></button></div></form>';
    box.querySelector('span').textContent=message;
    const [cancel,accept]=box.querySelectorAll('button');
    accept.textContent=back?'仅撤销正文':'仅重做正文';
    pending={box,id:null};
    cancel.onclick=clear;
    box.oncancel=e=>{e.preventDefault();clear()};
    box.onkeydown=e=>e.stopPropagation();
    accept.onclick=()=>{
      if(pending?.box!==box)return;
      clear();
      if(fileInfo!==owner||state.text!==source||state.readOnly||switching||pendingSave!==null)
        return notify('文稿已改变，未更新正文');
      commit(true);
      notify('已仅更新正文，请核对图片路径');
    };
    document.body.append(box);box.showModal();
  }
  function request(data,apply,replay,copied=0){
    if(pending||switching||composing||pageBusy||state.readOnly||pendingSave!==null||
        document.querySelector('dialog[open]'))return notify('请先完成当前操作');
    const box=document.createElement('dialog');
    box.textContent='等待系统确认图片操作…';box.oncancel=e=>e.preventDefault();
    box.onkeydown=e=>e.stopPropagation();
    document.body.append(box);box.showModal();
    const id=++serial;
    pending={id,apply,box,replay,copied,owner:fileInfo,source:state.text};
    try{send('movePicture',{id,...data})}
    catch{receive({id,message:'请求未发送'})}
  }
  function pathOf(path){
    const decoded=decodePicturePath(path);
    if(!decoded||decoded.split('/').length!==path.split('/').length)return;
    const parts=decoded.replace(/^\.\//,'').split('/');
    if(parts.some(name=>!name||name.startsWith('.')||name.endsWith('.')||name.trim()!==name||
       !/^[\p{L}\p{N} _().-]+$/u.test(name)))return;
    return parts.join('/');
  }
  function available(img){
    return desktop&&!state.large&&!fileInfo.recovered&&!fileInfo.imported&&img.naturalWidth&&
      img.src.startsWith('data:image/')&&pathOf(img.dataset.path);
  }
  function trash(img,source,owner,refs){
    const box=document.createElement('dialog');
    const windows=/^Win/i.test(navigator.platform),bin=windows?'回收站':'废纸篓';
    const title='将原图移入'+bin;
    box.id='picture-recycle';box.setAttribute('aria-label',title);
    box.innerHTML='<form><strong></strong><span></span><small></small>'+
      '<div><button type="button" autofocus>取消</button><button type="submit">继续…</button></div></form>';
    box.querySelector('strong').textContent=title;
    box.querySelector('span').textContent=img.dataset.path;
    box.querySelector('small').textContent='将移走磁盘原图，移除本文中的 '+refs.length+
      ' 处直接引用。其他文稿或引用式链接可能失效。'+
      (windows?'仅支持本地普通文件。如果系统无法确认回收位置，撤销只会还原文字，请在 Windows 回收站中恢复原图。':
        '如果系统没有返回恢复位置，撤销只会还原文字，需从废纸篓手动恢复原图。');
    box.querySelector('button').onclick=()=>box.close();
    box.onclose=()=>box.remove();
    box.onsubmit=e=>{
      e.preventDefault();box.close();
      if(!img.isConnected||source!==state.text||owner!==fileInfo||state.readOnly)return notify('文稿已改变，请重新选择图片');
      let text='',at=0;
      for(const ref of refs){text+=source.slice(at,ref.start);at=ref.end}
      text+=source.slice(at);
      request({action:'trash',source:img.dataset.path,data:img.src},token=>{
        recordPictureChange(text,(back,commit)=>{
          if(!token){
            commit();notify('仅更新文字，请从系统'+bin+'恢复原图');return;
          }
          request({action:back?'restore':'retrash',token},receipt=>{
            token=receipt;commit();
            if(!token)notify('撤销仅能还原文字，请从系统'+bin+'恢复原图');
          },{back,commit});
        });
        state.caret=refs[0].start;draw(text.length?null:0);
        notify(token?'已移入'+bin+'并移除引用，可撤销':'已移入'+bin+'，撤销只能还原文字');
      });
    };
    document.body.append(box);box.showModal();
  }
  function open(img,start,remove=false){
    const path=available(img);
    if(!path||!img.isConnected||state.readOnly||pending)return;
    const source=state.text,owner=fileInfo;
    let refs;
    try{
      refs=pictureReferences(source).items.filter(i=>pathOf(i.path)===path)
        .flatMap(i=>i.refs).sort((a,b)=>a.start-b.start);
    }catch(err){return notify(err.message)}
    if(!refs.some(r=>r.start===start))return notify('无法确认此处图片引用');
    if(remove)return trash(img,source,owner,refs);
    const box=document.createElement('dialog');
    box.id='picture-move';box.setAttribute('aria-label','移动或重命名图片');
    box.innerHTML='<form><strong>移动或重命名原图</strong>'+
      '<label>新路径，相对于文稿所在目录<input spellcheck="false" autocomplete="off" maxlength="1024" required></label>'+
      '<small></small><output role="status"></output><div>'+
      '<button type="button">取消</button><button type="submit">继续…</button></div></form>';
    const field=box.querySelector('input'),note=box.querySelector('output');
    box.querySelector('small').textContent='将同步修改本文中的 '+refs.length+' 处直接引用。只可移到已有子目录。其他文稿和引用式链接需自行更新。';
    box.querySelector('button').onclick=()=>box.close();
    box.onclose=()=>box.remove();
    box.onsubmit=e=>{
      e.preventDefault();
      if(!img.isConnected||source!==state.text||owner!==fileInfo||state.readOnly){
        box.close();return notify('文稿已改变，请重新选择图片');
      }
      const next=field.value.replace(/^\.\//,'');
      if(!next||pathOf(next)!==next||next===path||!/\.(png|jpe?g|webp|gif)$/i.test(next)||
         next.split('.').at(-1).toLowerCase()!==path.split('.').at(-1).toLowerCase()){
        note.textContent='请更改文件名或子目录，保留原扩展名。可用文字、数字、空格、括号、点、横线与下划线。';
        return;
      }
      const destination='./'+next;
      let text='',at=0,caret=0;
      for(const ref of refs){
        const after=imageCopyTarget(ref.raw,destination);
        if(!after){note.textContent='无法更新全部直接引用，未移动图片';return}
        text+=source.slice(at,ref.start);
        if(ref.start===start)caret=text.length;
        text+=after;at=ref.end;
      }
      text+=source.slice(at);
      if(new Blob([text]).size+4>LIMIT){note.textContent='修改后文稿将超过 2 MiB';return}
      box.close();
      request({action:'move',source:img.dataset.path,destination,data:img.src},token=>{
        recordPictureChange(text,(back,commit)=>{
          request({action:back?'undo':'redo',token},()=>commit(),{back,commit});
        });
        state.caret=caret;draw();notify('已移动原图并更新 '+refs.length+' 处引用，请保存文稿');
      });
    };
    field.value=path;document.body.append(box);box.showModal();field.focus();
    field.setSelectionRange(path.lastIndexOf('/')+1,path.lastIndexOf('.'));
  }
  function moveBatch(items,text,caret,count,copied=0){
    request({action:'moveBatch',items},token=>{
      recordPictureChange(text,(back,commit)=>{
        request({action:back?'undoBatch':'redoBatch',token},()=>commit(),{back,commit});
      });
      state.caret=caret;
      draw();
      notify('已移动 '+items.length+' 张原图'+(copied?'，另存 '+copied+' 张':'')+'，更新 '+count+' 处引用。请保存文稿');
    },null,copied);
  }
  return {available,open,receive,pathOf,moveBatch};
})();
