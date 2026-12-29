// Preserve the inline label, title, dimensions and neighbouring references.
function imageCopyTarget(before,path) {
  if (!path?.startsWith('./') || path.length>4096 ||
      path.slice(2).split('/').some(name=>!name||name.startsWith('.')||/[\\<>:?#%\p{Cc}]/u.test(name))) return;
  if(picturePaths.encodeCopies){
    path=imageDestination(path);
    if(!path)return;
  }
  return rewrittenPicture(before,path);
}

function rewrittenPicture(before,path){
  let next;
  if (before.startsWith('<')) {
    // Consume complete attribute strings so "src=" inside an alt is inert.
    const attrs=before.matchAll(/\s+([a-z]+)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi);
    const src=Array.from(attrs).find(match=>match[1].toLowerCase()==='src');
    if (!src) return;
    const end=src.index+src[0].length;
    next=before.slice(0,end-src[2].length)+'"'+path.replace(/&/g,'&amp;').replace(/"/g,'&quot;')+'"'+before.slice(end);
  } else {
    const ref=/^(!\[(?:\\.|[^\]\\\n])*\]\([ \t]*)(<[^<>]*>|[^\s)]+)/.exec(before);
    if (!ref) return;
    const target=path.replace(/&/g,'&amp;');
    next=ref[1]+(/[\s()]/.test(target)?'<'+target+'>':target)+before.slice(ref[0].length);
  }
  const blocks=call({op:'render',text:next,inline:false});
  if (blocks.length!==1) return;
  const view=document.createElement('template');
  view.innerHTML=blocks[0].html;
  const items=view.content.querySelectorAll('img');
  if (items.length===1 && items[0].dataset.path===path) return next;
}

let imageCopyId=0;
function imageCopyControls(dialog,img,before,start,current) {
  const source=img.getAttribute('src')||'';
  const raster=/^data:image\/(png|jpeg|gif|webp);base64,/i.exec(source);
  if (!raster || !img.naturalWidth) return;
  const path=img.dataset.path;
  const leaf=/^data:/i.test(path)?img.alt:
    (decodePicturePath(path.split('/').at(-1))||'').replace(/\.[^.]+$/,'');
  const stem=Array.from(leaf.normalize().replace(/[^\p{L}\p{N}_ -]+/gu,' ').trim()).slice(0,40).join('');
  const name=(stem||'图片')+'.'+raster[1].toLowerCase().replace('jpeg','jpg');
  const row=document.createElement('div');
  row.className='image-copy';
  const copy=document.createElement('button');
  copy.type='button';
  copy.textContent=desktop?'复制图片到文件夹…':'下载原图';
  row.append(copy);
  dialog.querySelector('form').append(row);
  if (!desktop) {
    copy.onclick=()=>{
      if (!current()) return;
      const link=document.createElement('a');
      link.href=source;
      link.download=name;
      link.click();
    };
    return;
  }
  const option=document.createElement('label'),use=document.createElement('input');
  use.type='checkbox';
  option.append(use,'改用副本');
  const help=document.createElement('small');
  help.textContent='选择文档所在文件夹或其子文件夹，可更新这处引用。';
  help.setAttribute('role','status');
  row.append(option,help);
  imageHost.single(row,dialog,source,before,start,current);
  copy.onclick=()=>{
    if (!current() || copy.disabled || pendingSave!==null) return;
    if(imageCopyReply)return notify('请等待图片副本写入完成');
    const id=++imageCopyId;
    const relink=use.checked;
    copy.disabled=use.disabled=true;
    function reply(info) {
      if (info.id!==id) return;
      imageCopyReply=null;
      copy.disabled=use.disabled=false;
      if (!dialog.open || info.cancelled) return;
      if (info.message) {
        help.textContent=info.message;
        return;
      }
      dialog.close();
      const done='已复制 '+info.name;
      if (!relink) return notify(done);
      if (!current() || !info.relative) return notify(done+'，原引用保持不变');
      const next=imageCopyTarget(before,info.relative);
      if (!next) return notify(done+'，原引用保持不变');
      replaceRange(start,start+before.length,next);
      state.caret=start;
      draw();
      notify(done+'，已更新这处引用');
    }
    imageCopyReply=reply;
    dialog.addEventListener('close',()=>{
      if (imageCopyReply===reply) imageCopyReply=null;
    },{once:true});
    try {send('copyImage',{id,name,data:source});}
    catch { reply({id,message:'无法保存图片副本'}); }
  };
}
