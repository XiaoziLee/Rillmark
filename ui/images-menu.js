// Match only source images emitted as independent parser events. A reference
// definition or a lookalike inside code must never shift the deletion target.
function pictureSpan(source,index,count,path,run){
  let ranges;
  try{ranges=call({op:'imageRanges',text:source,inline:state.inline})}catch{return}
  // An earlier image may be open as source. Its missing DOM element
  // must never shift commands onto a different copy of the same file.
  if(run)index=ranges.findIndex(([a,b])=>a===run.start&&b===run.end);
  else if(ranges.length!==count)return;
  if(!ranges[index])return;
  const [start,end]=ranges[index],raw=source.slice(start,end);
  const template=document.createElement('template');
  template.innerHTML=call({op:'render',text:raw,inline:state.inline}).map(r=>r.html).join('');
  const found=template.content.querySelectorAll('img[data-path]');
  if(found.length===1&&found[0].dataset.path===path)return {start,end,raw};
}
hooks.start.push(()=>{
  let open;
  const close=()=>{if(open){open.close();open.remove();open=null}};
  pageChanged.push(close);resetHooks.push(close);
  paper.addEventListener('contextmenu',event=>{
    const target=event.target.closest('img[data-path],.image-missing');
    if(!target||event.defaultPrevented||event.shiftKey||state.raw||composing||switching||pageBusy||
      document.querySelector('dialog[open]'))return;
    const block=blocks.find(b=>b.node?.contains(target));
    if(!block||!['paragraph','html','quote','list','heading'].includes(block.kind))return;
    const wrapper=target.closest('.inline-typeset-image');
    const run=wrapper?.picture,body=state.text.slice(block.start,block.end);
    if(active?.block===block&&(!run||active.field?.value!==body||active.start!==block.start||
       wrapper.closest('.inline-sheet')?.layout?.source!==body))return;
    const img=target.restoreImage??target,path=img.dataset.path;
    const images=Array.from(block.node.querySelectorAll('img[data-path],.image-missing'));
    const index=images.indexOf(target);
    if(!path||index<0)return;
    event.preventDefault();event.stopPropagation();
    const source=state.text,owner=fileInfo;
    const span=pictureSpan(body,index,images.length,path,run);
    const start=block.start+(span?.start??0);
    const valid=()=>!pageBusy&&!switching&&!composing&&!state.raw&&fileInfo===owner&&state.text===source&&target.isConnected;
    const box=open=document.createElement('dialog');
    box.id='picture-menu';box.setAttribute('aria-label','图片操作');
    const info=document.createElement('small');
    const embedded=/^data:/i.test(path);
    info.textContent=embedded?'嵌入图片':path;
    info.title=info.textContent;
    box.append(info);
    function action(label,callback,disabled=false){
      const button=document.createElement('button');button.type='button';
      button.textContent=label;button.disabled=disabled;
      button.onclick=()=>{
        close();
        if(!valid())return notify('文稿已变化，请重新选择图片');
        callback();
      };
      box.append(button);return button;
    }
    const locked=!span||state.readOnly;
    if(remotePictures.address(path)){
      if(remotePictures.cached(path))action('隐藏网络图片',()=>remotePictures.forget(path));
      else action('加载这张网络图片…',()=>remotePictures.review(path,valid));
    }
    if(!embedded)action('复制图片地址',()=>copyAs('markdown',path));
    action('复制 Markdown 引用',()=>copyAs('markdown',span.raw),!span);
    if(!target.restoreImage&&['paragraph','html'].includes(block.kind)){
      action('图片尺寸与副本…',()=>{
        if(!openImageSize(img,block,index,images.length,span))notify('请在源码中调整此处引用');
      },locked);
    }
    action('编辑此处引用',()=>draw(start+1,start+1,{imageSource:true}),locked);
    if(!embedded&&pictureLocation.available(path)){
      action(absolutePicture(path)?'改用相对路径…':'改用绝对路径…',
        ()=>pictureLocation.convert(path,start,span.raw),locked);
    }
    if(!target.restoreImage&&pictureMoves.available(img)){
      action('移动或重命名原图…',()=>pictureMoves.open(img,start),locked);
    }
    action('移除此处引用',()=>{
      if(state.readOnly)return;
      replaceRange(start,start+span.raw.length,'');
      draw(state.text.length?null:0);
      notify(embedded?'已移除此处嵌入图片':'已移除此处引用，原图保留在磁盘上');
    },locked);
    if(!target.restoreImage&&pictureMoves.available(img)&&/Mac|Linux|^Win/i.test(navigator.platform)){
      const bin=/^Win/i.test(navigator.platform)?'回收站':'废纸篓';
      action('将原图移入'+bin+'…',()=>pictureMoves.open(img,start,true),locked);
    }
    action('取消',()=>{});
    box.oncancel=e=>{e.preventDefault();close()};
    box.onpointerdown=e=>{if(e.target===box){e.preventDefault();close()}};
    box.onkeydown=e=>{
      e.stopPropagation();
      if(!['ArrowUp','ArrowDown','End','Home'].includes(e.key))return;
      e.preventDefault();
      const buttons=Array.from(box.querySelectorAll('button:enabled'));
      const n=buttons.length,i=buttons.indexOf(document.activeElement);
      buttons[e.key==='Home'?0:e.key==='End'?n-1:(i+n+(e.key==='ArrowDown'?1:-1))%n].focus();
    };
    document.body.append(box);box.showModal();
    box.style.left=Math.max(6,Math.min(event.clientX,innerWidth-box.offsetWidth-6))+'px';
    box.style.top=Math.max(6,Math.min(event.clientY,innerHeight-box.offsetHeight-6))+'px';
  });
});
