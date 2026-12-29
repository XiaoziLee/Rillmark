// Batch reads share the preview loader. Only references with complete parser
// ranges are eligible for rewriting. Binary files never enter the undo history.
function pictureReferences(source,filter,reviewNetwork=false){
  const ranges=call({op:'imageRanges',text:source,inline:state.inline});
  const groups=new Map(),template=document.createElement('template');
  let skipped=0,networkCount=0;
  for(const [start,end] of ranges){
    const raw=source.slice(start,end);
    template.innerHTML=call({op:'render',text:raw,inline:state.inline}).map(row=>row.html).join('');
    const images=template.content.querySelectorAll('img[data-path]');
    const img=images[0],path=img?.dataset.path;
    const remote=reviewNetwork&&remotePictures.address(path);
    if(!path||images.length!==1||!remote&&(filter?!filter(path):!path.startsWith('data:image/')&&/^(?:\/\/|[a-z][\w.+-]*:)/i.test(path.trim()))){
      skipped++;continue;
    }
    const proposal=imageCopyTarget(raw,'./check.png');
    if(!proposal){skipped++;continue}
    const test=call({op:'imageRanges',text:proposal,inline:state.inline});
    if(test.length!==1||test[0][0]!==0||test[0][1]!==proposal.length){skipped++;continue}
    if(!groups.has(path)){
      if(remote&&++networkCount>64){skipped++;continue}
      const name=(remote?remote.pathname:path).split('/').at(-1);
      const leaf=path.startsWith('data:')?img.alt:(decodePicturePath(name)||img.alt).replace(/\.[^.]+$/,'');
      groups.set(path,{path,label:leaf||'图片',refs:[],remote});
    }
    groups.get(path).refs.push({start,end,raw});
  }
  if([...groups.values()].filter(item=>!item.remote).length>64)throw Error('一次最多整理 64 张不同的图片');
  return {items:[...groups.values()],skipped};
}
function collectPictures(){
  if(!desktop||pageBusy||pendingSave!==null||composing||switching||state.readOnly||imageCopyReply)return;
  if(state.large)return notify('请在普通文稿中整理图片');
  if(fileInfo.recovered)return notify('请先另存恢复副本');
  const folder=imageCopyFolder();
  if(!folder)return notify('请检查 typora-copy-images-to 的相对目录');
  const source=state.text,doc=documentId,owner=fileInfo;
  let batch;
  try{batch=pictureReferences(source,null,true)}catch(error){return notify(error.message)}
  const {items,skipped}=batch;
  const local=items.filter(item=>!item.remote),online=items.filter(item=>item.remote);
  const controller=new AbortController();
  const box=document.createElement('dialog');box.id='picture-collection';
  box.setAttribute('aria-label','整理本文图片');
  box.innerHTML='<strong>整理本文图片</strong><p></p><section></section><output></output><div><button>取消</button><button>复制并更新引用</button></div>';
  const [cancel,copy]=box.querySelectorAll('button'),status=box.querySelector('output');
  const list=box.querySelector('section');
  const selected=()=>[...local,...online.filter(item=>item.check.checked)];
  function summary(){
    const chosen=selected(),count=chosen.reduce((n,item)=>n+item.refs.length,0);
    const omitted=skipped+online.filter(item=>!item.check.checked).reduce((n,item)=>n+item.refs.length,0);
    const downloads=chosen.length-local.length;
    box.querySelector('p').textContent='在文稿目录的 '+folder+' 中保存 '+local.length+' 张本地图片'+
      (downloads?'和 '+downloads+' 张网络图片':'')+'的副本，更新 '+count+' 处引用。跳过 '+omitted+' 处网络或不支持的引用。保留原图，正文修改可一次撤销。';
    copy.disabled=!count||chosen.length>64;
    copy.textContent=downloads?'下载、复制并更新引用':'复制并更新引用';
    status.textContent=chosen.length>64?'一次最多整理 64 张不同的图片':'';
  }
  for(const item of local){
    const el=document.createElement('div');
    el.textContent=item.label+' · '+item.refs.length+' 处';
    list.append(el);item.row=el;
  }
  if(online.length){
    const help=document.createElement('small');
    help.textContent='仅下载下方勾选的 HTTPS 图片。站点会看到你的 IP 地址。不附带 Cookie，拒绝跳转。单张限 8 MiB，读取失败保留原链接。';
    list.append(help);
    for(const item of online){
      const row=document.createElement('div'),choice=document.createElement('label');
      const check=item.check=document.createElement('input');
      check.type='checkbox';check.onchange=summary;
      choice.append(check,item.remote.href+' · '+item.refs.length+' 处');
      row.append(choice);list.append(row);item.row=row;
    }
  }
  summary();
  let cancelled=false,running=false;
  const close=()=>{
    controller.abort();
    const index=resetHooks.indexOf(close);
    if(index>=0)resetHooks.splice(index,1);
    box.close();box.remove();
  };
  resetHooks.push(close);
  function stop(){
    cancelled=true;controller.abort();
    if(!running)return close();
    cancel.disabled=true;status.textContent='正在停止，已写入的副本将保留…';
  }
  cancel.onclick=stop;
  box.oncancel=e=>{e.preventDefault();stop()};
  const current=()=>!cancelled&&box.open&&doc===documentId&&fileInfo===owner&&source===state.text&&
    !state.readOnly&&!switching&&!pageBusy&&pendingSave===null&&!composing&&folder===imageCopyFolder();
  copy.onclick=async event=>{
    if(running)return;
    const chosen=selected();
    if(chosen.length>64||chosen.length>local.length&&!event.isTrusted)return;
    for(const item of online)item.check.disabled=true;
    running=true;copy.disabled=true;cancel.textContent='停止';
    let total=0,files=0,missed=0;
    const edits=[];
    for(const item of chosen){
      if(!current())break;
      try{
        if(total>=32*1024*1024)throw Error('已达到本次复制的大小上限');
        const data=item.remote?remotePictures.cached(item.path)??await remotePictures.download(item.path,controller.signal)
          :await imageView.resolve(item.path);
        if(!current())break;
        if((total+=data.length)>32*1024*1024)throw Error('已达到本次复制的大小上限');
        const result=await writeImageCopy(item.label,data,folder);
        files++;
        const rewritten=item.refs.map(ref=>({...ref,text:imageCopyTarget(ref.raw,result.relative)}));
        if(rewritten.some(edit=>!edit.text))throw Error('已复制，引用需手动更新');
        edits.push(...rewritten);
        item.row.textContent=item.label+' → '+result.relative;
      }catch(e){
        missed++;item.row.textContent=item.label+' · '+e.message;
      }
      status.textContent='已复制 '+files+' 张，未完成 '+missed+' 张';
    }
    running=false;cancel.disabled=false;
    if(!current()){
      close();return notify('已停止，保留 '+files+' 份副本，未改动正文');
    }
    if(edits.length){
      edits.sort((a,b)=>a.start-b.start);
      let text='',at=0;
      for(const edit of edits){text+=source.slice(at,edit.start)+edit.text;at=edit.end}
      text+=source.slice(at);
      if(new Blob([text]).size+4>LIMIT){
        status.textContent='正文将超过 2 MiB，保留副本，未更新引用。';
        cancel.textContent='关闭';return;
      }
      replaceRange(0,source.length,text);state.caret=edits[0].start;
      draw();
    }
    const message='已复制 '+files+' 张，已更新 '+edits.length+' 处引用';
    if(missed){
      status.textContent=message+'，'+missed+' 张未完成，请核对列表。';cancel.textContent='关闭';
    }else{close();notify(message)}
  };
  document.body.append(box);box.showModal();
}
