// Copying is a desktop-only preference. A document cannot opt itself in.
// If an explicit location is malformed, leave the source untouched.
function imageCopyFolder(){
  const raw=documentImageHeader();
  if(raw===null)return null;
  const prefix=raw.replace(/^\ufeff/,'').replace(/\r\n?/g,'\n');
  const fallback='assets';
  if(!/^---[ \t]*\n/.test(prefix))return fallback;
  const end=prefix.slice(4).search(/^(?:---|\.\.\.)[ \t]*$/m);
  if(end===-1)return fallback;
  const yaml=prefix.slice(0,end+4);
  if(!/^typora-copy-images-to[ \t]*:/im.test(yaml))return fallback;
  const basename=state.name.replace(/\.[^.]+$/,'');
  const value=imageRoot(prefix,'copy');
  if(!value||value.split('/').includes('..'))return null;
  const relative=value.replaceAll('$'+'{filename}',()=>basename);
  if(relative==='.')return '.';
  const path=relative.replace(/^\.\//,'');
  if(path.length>512||path.split('/').some(p=>!p||p.startsWith('.')||p.endsWith('.')||
      !/^[\p{L}\p{N} _().-]+$/u.test(p)||p.trim()!==p))return null;
  return path;
}
function enableImageCopies(panel){
  picturePathChoices(panel);
  if(!desktop)return;
  const row=document.createElement('section');row.className='theme-options';
  const label=document.createElement('span');label.textContent='插入本地图片';
  const choice=document.createElement('button');choice.id='copy-images-on-insert';
  choice.type='button';choice.textContent='复制到文稿目录';
  const hint=document.createElement('span');
  const absolute=document.createElement('button');
  absolute.id='copy-images-absolute';absolute.type='button';
  absolute.textContent='新副本使用绝对路径';
  const key='rillmark.images.autoCopy',absoluteKey='rillmark.images.copyAbsolute';
  try{absoluteOnInsert=localStorage.getItem(absoluteKey)==='1'}catch{}
  try{copyOnInsert=localStorage.getItem(key)==='1'}catch{}
  const update=()=>{
    choice.setAttribute('aria-pressed',String(copyOnInsert));
    absolute.hidden=!copyOnInsert;
    absolute.setAttribute('aria-pressed',String(absoluteOnInsert));
    hint.textContent=copyOnInsert&&absoluteOnInsert?'新副本的完整磁盘路径会写入文稿。指定站点根目录的文稿仍用相对链接。':copyOnInsert?'优先使用 typora-copy-images-to 指定的子目录，默认使用 assets。撤销正文会保留图片文件。':'把图片数据嵌入文稿，合计最多 1 MiB。';
    const tool=$('#insert-image');
    if(tool)tool.title=copyOnInsert?'将本地图片复制到文稿目录并插入'+(absoluteOnInsert?'绝对':'相对')+'链接':'嵌入本地图片，合计不超过 1 MiB';
  };
  choice.onclick=()=>{
    copyOnInsert=!copyOnInsert;update();
    try{localStorage.setItem(key,copyOnInsert?'1':'0')}catch{notify('设置仅在当前窗口生效')}
  };
  function preferAbsolute(value){
    absoluteOnInsert=value;update();
    try{localStorage.setItem(absoluteKey,value?'1':'0')}catch{notify('设置仅在当前窗口生效')}
  }
  absolute.onclick=()=>{
    if(absoluteOnInsert)return preferAbsolute(false);
    const box=document.createElement('dialog');
    box.id='copy-path-confirm';box.setAttribute('aria-label','写入图片的完整路径');
    box.innerHTML='<strong>把本机目录写进文稿？</strong>'+
      '<p>今后插入图片副本时，路径可能包含你的用户名。分享前请先检查，其他电脑可能无法显示这些图片。</p>'+
      '<p>这项设置会保留到下次启动。已有引用和批量整理不受影响。</p>'+
      '<div><button autofocus>取消</button><button>使用绝对路径</button></div>';
    const done=value=>{
      box.close();box.remove();
      if(value&&copyOnInsert)preferAbsolute(true);
      if(!panel.isConnected)$('#view').focus();
    };
    box.oncancel=e=>{e.preventDefault();done(false)};
    const [no,yes]=box.querySelectorAll('button');
    no.onclick=()=>done(false);yes.onclick=()=>done(true);
    document.body.append(box);box.showModal();
  };
  const collect=document.createElement('button');
  collect.id='collect-images';collect.type='button';collect.textContent='整理本文图片…';
  collect.onclick=collectPictures;
  const move=document.createElement('button');
  move.id='move-images';move.type='button';move.textContent='批量移动原图…';move.onclick=moveLocalPictures;
  const paths=document.createElement('button');
  paths.id='convert-picture-paths';paths.type='button';paths.textContent='批量转换图片路径…';
  paths.onclick=convertDocumentPictures;
  row.append(label,choice,absolute,collect,move,paths,hint);panel.append(row);update();
  imageHost.mount(row);
}
let copyOnInsert=false,absoluteOnInsert=false;
function absoluteCopyRequested(){
  return desktop&&copyOnInsert&&absoluteOnInsert&&documentImageHeader()!==null&&!currentImageRoot()&&!fileInfo.recovered&&!fileInfo.imported;
}
async function localImageLink(ref,folder,absolute,previews){
  if(imageCopyReply||pendingSave!==null)throw Error('请等待其他保存任务完成');
  const parts=/^!\[((?:\\.|[^\]\\])*)\]\((data:image\/(png|jpeg|webp|gif);base64,[^)]*)\)$/i.exec(ref);
  if(!parts)throw Error('无法识别图片');
  const result=await writeImageCopy(parts[1],parts[2],folder,absolute);
  let next=imageCopyTarget(ref,result.relative);
  if(absolute&&next){
    let path=result.absolute;
    if(!absolutePicture(path)||!path.endsWith(result.relative.slice(1)))
      throw Error('副本已保存，未获得可用的本机绝对路径，正文保持不变');
    if(picturePaths.encodeCopies)path=path.replace(/[\s()]/gu,ch=>ch==='('?'%28':ch===')'?'%29':encodeURIComponent(ch));
    if(!absolutePicture(path))throw Error('副本已保存，路径过长，正文保持不变');
    next=rewrittenPicture(ref,path);
    if(next)previews.push(path);
  }
  if(!next)throw Error('副本已保存，无法插入此路径');
  return next;
}
async function writeImageCopy(label,data,folder,absolute=false){
  if(imageCopyReply||pendingSave!==null)throw Error('请等待其他保存任务完成');
  const mime=/^data:image\/(png|jpeg|webp|gif);base64,/i.exec(data)?.[1];
  if(!mime)throw Error('图片数据无效');
  const stem=Array.from(label.normalize().replace(/[^\p{L}\p{N}_ -]+/gu,' ').trim()).slice(0,40).join('')||'图片';
  const name=stem+'.'+mime.replace('jpeg','jpg');
  const id=++imageCopyId;
  const result=await new Promise((resolve,reject)=>{
    const release=()=>{if(imageCopyReply===reply)imageCopyReply=null;clearTimeout(timer)};
    const timer=setTimeout(()=>{release();reject(Error('副本写入超时，请检查文件夹'))},30000);
    const reply=info=>{if(info.id===id){release();resolve(info)}};
    imageCopyReply=reply;
    try{send('copyImage',{id,name,data,folder,absolute:absolute||undefined})}
    catch(e){release();reject(e)}
  });
  if(result.message||!result.relative)throw Error(result.message||'没有获得可用的相对路径');
  return result;
}
