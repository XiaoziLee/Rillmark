// Group alternate Markdown spellings of the same local path. Never infer
// approval for a move from the copy preference or a YAML path.
let activePictureBatch;
resetHooks.push(()=>activePictureBatch?.());
function moveLocalPictures(){
  if(!desktop||pageBusy||switching||state.readOnly||pendingSave!==null||composing||activePictureBatch||imageCopyReply)return;
  if(state.large||!documentId||fileInfo.imported||fileInfo.recovered)
    return notify('请先打开已保存的普通文稿');
  const source=state.text,owner=fileInfo,doc=documentId;
  let catalog;
  try{catalog=pictureReferences(source,path=>path.startsWith('data:image/')||!!pictureMoves.pathOf(path),true)}
  catch(error){return notify(error.message)}
  const paths=new Map(),extras=[];
  for(const item of catalog.items){
    if(item.remote||item.path.startsWith('data:image/')){extras.push(item);continue}
    const name=pictureMoves.pathOf(item.path);
    if(!paths.has(name))paths.set(name,{name,source:item.path,refs:[]});
    const group=paths.get(name);
    if(item.path.includes('%'))group.source=item.path;
    group.refs.push(...item.refs);
  }
  if(!paths.size&&!extras.length)return notify('没有可移动的本地图片。仅支持文稿目录内的直接引用');
  const box=document.createElement('dialog');
  box.id='move-picture-batch';box.setAttribute('aria-label','批量移动原图');
  box.innerHTML='<form><strong>批量移动原图</strong>'+
    '<label>现有目标文件夹（相对文稿目录）<input type="text" maxlength="512" spellcheck="false" required></label>'+
    '<small>保留文件名，更新本文中的直接引用。其他文稿和引用式链接可能失效。最多 32 张，编码后合计 16 MiB。</small>'+
    '<section></section><output role="status"></output><div><button type="button" autofocus>取消</button>'+
    '<button type="submit">继续…</button></div></form>';
  const field=box.querySelector('input'),list=box.querySelector('section'),status=box.querySelector('output');
  const [cancel,submit]=box.querySelectorAll('button');
  field.value=imageCopyFolder()??'assets';
  const entries=[...paths.values()];
  const destination=()=>field.value==='.'?'':field.value.replace(/^\.\//,'')+'/';
  let running=false,written=0;
  const controller=new AbortController();
  for(const entry of entries){
    const label=document.createElement('label'),input=entry.check=document.createElement('input');
    input.type='checkbox';input.checked=entries.length<=32;
    label.append(input,entry.name+' · '+entry.refs.length+' 处');
    list.append(label);input.onchange=update;
  }
  const copies=reviewedPictureCopies(list,extras,update);
  function selection(build=false){
    const chosen=copies(running);
    const dir=destination();
    const names=new Set(),picked=[],edits=[];
    let count=0;
    if(dir&&pictureMoves.pathOf(dir+'sample.png')!==dir+'sample.png')
      throw Error('请填写现有子目录或用一个点表示文稿目录');
    for(const entry of entries)entry.check.disabled=running||dir+entry.name.split('/').at(-1)===entry.name;
    for(const entry of entries){
      const leaf=entry.name.split('/').at(-1);
      const next=dir+leaf;
      if(!entry.check.checked||next===entry.name)continue;
      const key=leaf.normalize().toLowerCase();
      if(names.has(key))throw Error('存在同名图片 '+leaf+'，请只勾选一张或先改名');
      names.add(key);
      const target='./'+next;
      count+=entry.refs.length;
      if(build)for(const ref of entry.refs){
        const text=imageCopyTarget(ref.raw,target);
        if(!text)throw Error('无法安全更新 '+leaf+' 的全部引用');
        edits.push({...ref,text});
      }
      picked.push({source:entry.source,destination:target});
    }
    if(!picked.length&&!chosen.length)throw Error('请选择图片。已在目标目录中的图片不会移动');
    if(picked.length+chosen.length>32)throw Error('一次最多整理 32 张图片');
    count+=chosen.reduce((total,row)=>total+row.refs.length,0);
    return {picked,chosen,count,edits,folder:dir.slice(0,-1)||'.',names};
  }
  function update(){
    submit.disabled=true;
    if(running||written){copies(true);return}
    try{
      const {picked,chosen,count}=selection();
      const downloads=chosen.filter(row=>row.remote).length;
      const note=chosen.length?'，另存 '+chosen.length+' 张'+(downloads?'（含网络图 '+downloads+' 张）':''):'';
      status.textContent='将移动 '+picked.length+' 张原图'+note+'，更新 '+count+' 处引用。'+
        (picked.length?'请在下一步核对移动路径':'保留原图');
      submit.textContent=(downloads?'下载并另存':chosen.length?'另存副本':'继续')+(picked.length?'…':'');
      submit.disabled=false;
    }catch(e){status.textContent=e.message}
  }
  function close(){
    if(activePictureBatch!==close)return;
    activePictureBatch=null;
    controller.abort();
    box.close();box.remove();
  }
  activePictureBatch=close;
  function stop(){
    close();
    if(running)notify('已停止，未移动原图。已发起写入的副本可能保留');
  }
  field.oninput=update;cancel.onclick=stop;
  box.oncancel=e=>{e.preventDefault();stop()};
  const valid=()=>box.open&&doc===documentId&&owner===fileInfo&&source===state.text&&
    !composing&&!switching&&!state.readOnly&&!pageBusy&&pendingSave===null;
  box.onsubmit=async event=>{
    event.preventDefault();
    if(running||written||!event.isTrusted||submit.disabled)return;
    if(!valid())return close();
    try{
      const {picked,chosen,edits,folder,names}=selection(true);
      running=field.disabled=submit.disabled=true;
      copies(true);cancel.textContent='停止';
      for(const {check} of entries)check.disabled=true;
      let size=0,index=0;
      for(const row of picked){
        status.textContent='正在核对原图 '+(++index)+' / '+picked.length;
        row.data=await imageView.resolve(row.source);
        if(!valid())return close();
        if((size+=row.data.length)>16*1024*1024)throw Error('图片编码后合计超过 16 MiB，请减少数量');
      }
      // Finish reading every selected source before any writes. A failed
      // download must not leave a partially moved set of local pictures.
      const staged=[];
      for(const item of chosen){
        status.textContent='正在读取副本 '+(staged.length+1)+' / '+chosen.length;
        const data=item.remote?remotePictures.cached(item.path)??await remotePictures.download(item.path,controller.signal)
          :await imageView.resolve(item.path);
        if(!valid())return close();
        if((size+=data.length)>16*1024*1024)throw Error('图片编码后合计超过 16 MiB，请减少数量');
        staged.push({item,data});
      }
      let sequence=0;
      for(const {item,data} of staged){
        // Keep even numbered collision suffixes out of the namespace
        // reserved for local files that will be moved after confirmation.
        let stem;
        do{stem='副本'+(++sequence)+'-'}while([...names].some(name=>name.startsWith(stem)));
        status.textContent='正在另存 '+(written+1)+' / '+chosen.length;
        const result=await writeImageCopy(stem+item.label,data,folder);
        written++;
        if(!valid())return close();
        for(const ref of item.refs)edits.push({...ref,text:imageCopyTarget(ref.raw,result.relative)});
      }
      const {text,caret}=pictureBatchText(source,edits);
      close();
      if(picked.length)return pictureMoves.moveBatch(picked,text,caret,edits.length,written);
      replaceRange(0,source.length,text);state.caret=caret;draw();
      notify('已另存 '+written+' 张图片，更新 '+edits.length+' 处引用。撤销后保留副本');
    }catch(error){
      if(!valid())return close();
      running=field.disabled=false;
      update();cancel.textContent='取消';
      status.textContent=error.message+'。尚未移动原图'+(written?'，保留 '+written+' 份副本':'');
      if(written){
        // Retrying in place could duplicate previously committed copies.
        cancel.textContent='关闭';submit.disabled=true;field.disabled=true;
        for(const control of list.querySelectorAll('input'))control.disabled=true;
      }
    }
  };
  document.body.append(box);box.showModal();update();
}
