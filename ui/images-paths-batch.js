// Resolve each unique image with the same native, document-scoped check
// as a single conversion. Keep the proposal separate until final approval.
function convertDocumentPictures(){
  if(!desktop||pageBusy||switching||composing||pendingSave!==null||document.querySelector('dialog[open]'))return;
  if(state.readOnly)return notify('请先退出只读模式');
  if(state.large)return notify('超大文稿中请右键图片，逐处转换路径');
  if(!documentId||fileInfo.recovered||fileInfo.imported)return notify('请先保存文稿');
  if(currentImageRoot())return notify('文稿已设置站点根目录，请保留站点路径');
  const doc=documentId,owner=fileInfo,source=state.text,base=imageView.base;
  let refs;
  try{refs=pictureReferences(source,pictureLocation.available)}
  catch(e){return notify(e.message)}
  const box=document.createElement('dialog');
  box.id='picture-paths';box.setAttribute('aria-label','批量转换图片路径');
  box.innerHTML='<strong>批量转换图片路径</strong>'+
    '<label>将本文图片改为 <select><option value="relative">相对路径</option>'+
    '<option value="absolute">绝对路径</option></select></label>'+
    '<small></small><section></section><output aria-live="polite"></output>'+
    '<div><button autofocus>取消</button><button disabled>核对路径</button></div>';
  const select=box.querySelector('select'),list=box.querySelector('section');
  const status=box.querySelector('output'),help=box.querySelector('small');
  const [cancel,run]=box.querySelectorAll('button');
  const current=()=>box.open&&documentId===doc&&fileInfo===owner&&source===state.text&&
    base===imageView.base&&!pageBusy&&!switching&&!composing&&!state.readOnly&&pendingSave===null;
  function close(){
    pictureLocation.stop(box);
    if(box.open)box.close();
    box.remove();
  }
  function changed(){
    close();notify('文稿或保存状态已变化，未修改图片引用');
  }
  box.oncancel=e=>{e.preventDefault();close()};
  box.onkeydown=e=>e.stopPropagation();
  cancel.onclick=close;
  function choose(){
    const absolute=select.value==='absolute';
    const items=refs.items.filter(item=>absolute!==absolutePicture(item.path));
    let skipped=refs.skipped;
    for(const item of refs.items)if(!items.includes(item))skipped+=item.refs.length;
    list.replaceChildren();
    help.textContent=(absolute?'绝对路径可能透露本机用户名，分享前请核对。':'相对路径以当前文稿所在目录为起点。')+
      '只修改引用，不移动图片文件，整次操作可撤销。';
    status.textContent='待核对 '+items.length+' 张图片，跳过 '+skipped+' 处已符合要求或不支持的引用。';
    run.textContent='核对路径';
    run.disabled=!items.length;
    run.onclick=async()=>{
      if(!current())return changed();
      run.disabled=select.disabled=true;
      cancel.textContent='停止';
      const edits=[],previews=[];
      for(const [i,item] of items.entries()){
        status.textContent='正在核对 '+(i+1)+' / '+items.length;
        const info=await pictureLocation.lookup(item.path,box);
        if(!box.open)return;
        if(!current())return changed();
        const path=pictureLocation.destination(info,absolute);
        const row=document.createElement('p');
        const group=path&&item.refs.map(ref=>({...ref,text:rewrittenPicture(ref.raw,path)}));
        if(!group||group.some(edit=>!edit.text)){
          skipped+=item.refs.length;
          row.textContent=item.path+' · '+(info.message||'无法转换，保留原引用');
        }else{
          edits.push(...group);
          if(absolute)previews.push(path);
          row.textContent=item.path+' → '+path+'（'+group.length+' 处）';
        }
        list.append(row);
      }
      select.disabled=false;cancel.textContent='取消';
      status.textContent='将修改 '+edits.length+' 处引用，保留 '+skipped+' 处。';
      if(!edits.length)return;
      edits.sort((a,b)=>a.start-b.start);
      let text='',at=0;
      for(const edit of edits){
        if(edit.start<at||source.slice(edit.start,edit.end)!==edit.raw)return changed();
        text+=source.slice(at,edit.start)+edit.text;
        at=edit.end;
      }
      text+=source.slice(at);
      if(new Blob([text]).size+4>LIMIT){
        status.textContent='转换后文稿将超过 2 MiB，未修改引用。';return;
      }
      run.disabled=false;
      run.textContent='应用转换';
      run.onclick=()=>{
        if(!current()||absolute!==(select.value==='absolute'))return changed();
        close();
        for(const path of previews)explicitPicturePreviews.add(path);
        replaceRange(0,source.length,text);state.caret=edits[0].start;draw();
        notify('已转换 '+edits.length+' 处图片引用，可撤销');
      };
      cancel.focus();
    };
  }
  if(!refs.items.some(item=>absolutePicture(item.path)))select.value='absolute';
  select.onchange=choose;choose();
  document.body.append(box);box.showModal();
}
resetHooks.push(()=>{
  const box=document.getElementById('picture-paths');
  if(box){box.close();box.remove()}
});
