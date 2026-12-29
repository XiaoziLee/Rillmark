// Only paths inside the selected, already listed workspace participate.
// No requests are sent to enumerate, read or write other manuscripts.
function workspaceReferencePlan(catalog,item){
  const root=catalog.root(),doc=documentId,text=state.text;
  if(!root||!desktop||state.large||state.readOnly||!text||fileInfo.imported||fileInfo.recovered)return;
  const stale=()=>catalog.root()!==root||documentId!==doc||state.text!==text||state.large||state.readOnly||
    pendingSave!==null||pageBusy||composing||switching;
  function locate(){
    const queue=[[root,[]]];
    let current,target;
    for(let i=0;i<queue.length;i++){
      const [dir,parent]=queue[i];
      for(const child of dir.entries||[]){
        const path=[...parent,child.name];
        if(child===item)target=path;
        if(child.folder){if(child.entries)queue.push([child,path])}
        else if(catalog.current(child))current=path;
        if(current&&target)return {current,target};
      }
    }
  }
  const before=locate();
  if(!before)return;
  return ()=>{
    if(stale()||$('dialog[open]'))return;
    const after=locate();
    if(!after)return;
    let edits;
    try{
      edits=call({op:'documentRanges',text}).flatMap(([start,end])=>{
        const was=text.slice(start,end);
        const next=rebaseDocumentPath(was,before,after,item.folder);
        return next&&was!==next?[{was,next,start,end}]:[];
      });
      const customRoot=currentImageRoot();
      if(!customRoot)edits.push(...rebaseWorkspacePictures(text,before,after,item.folder));
      if(text.includes(']:')){
        for(const row of call({op:'definitionPaths',text,inline:state.inline})){
          const {start,end,picture}=row;
          if(picture&&(customRoot||!item.folder&&before.current.join('/')===after.current.join('/')))continue;
          const was=text.slice(start,end);
          const next=rebaseDocumentPath(was,before,after,item.folder);
          if(next&&was!==next)edits.push({start,end,was,next,definition:row});
        }
      }
      edits.sort((a,b)=>a.start-b.start);
      if(edits.some((edit,i)=>i&&edits[i-1].end>edit.start))return notify('引用范围重叠，请手动核对链接');
    }catch(error){return notify(error.message)}
    if(!edits.length)return;
    const panel=document.createElement('dialog');
    panel.id='workspace-references';panel.setAttribute('aria-labelledby','workspace-references-title');
    panel.innerHTML='<strong id="workspace-references-title">更新本文的相对链接</strong>'+
      '<p>文件位置已改变。以下修改只应用于当前文稿，确认后可撤销。共享定义会同时影响所有引用。其他文件和短名需要另行检查。</p>'+
      '<section></section><output role="status"></output>'+
      '<div><button type="button" autofocus>跳过</button><button type="button">更新链接</button></div>';
    const list=panel.querySelector('section'),count=panel.querySelector('output');
    const [cancel,apply]=panel.querySelectorAll('button');
    function update(){
      const n=edits.filter(edit=>edit.box.checked).length;
      count.textContent='已选 '+n+' / '+edits.length+' 处';apply.disabled=!n;
    }
    for(const change of edits){
      const row=document.createElement('label');
      const check=change.box=document.createElement('input');
      check.type='checkbox';check.checked=true;check.onchange=update;
      const old=document.createElement('s'),replacement=document.createElement('span');
      old.textContent=change.originalPath??change.was;
      replacement.textContent=change.newPath??change.next;
      if(change.newPath)check.setAttribute('aria-label','更新图片路径 '+change.originalPath+' 为 '+change.newPath);
      row.append(check,old,replacement);
      if(change.definition){
        const detail=document.createElement('small'),{label,count,picture}=change.definition;
        detail.textContent=(picture?'图片':'文稿')+'定义 ['+label+']，共 '+count+' 处引用';
        check.setAttribute('aria-label',detail.textContent+'，更新 '+change.was+' 为 '+change.next);
        row.className='shared-reference';row.append(detail);
      }
      list.append(row);
    }
    const close=()=>{panel.close();panel.remove()};
    cancel.onclick=close;
    panel.oncancel=e=>{e.preventDefault();close()};
    apply.onclick=()=>{
      const current=locate();
      if(!panel.open||stale()||JSON.stringify(current)!==JSON.stringify(after)){
        close();return notify('文稿或目录已变化，未修改链接');
      }
      let value='',p=0;
      for(const change of edits){
        if(!change.box.checked)continue;
        value+=text.slice(p,change.start)+change.next;
        p=change.end;
      }
      value+=text.slice(p);
      const total=new Blob([serialized()]).size+new Blob([value]).size-new Blob([text]).size;
      if(total>LIMIT){count.textContent='更新后超过 2 MiB，请减少选中的链接';return}
      close();
      if(value===text)return;
      replaceRange(0,text.length,value);state.caret=edits.find(change=>change.box.checked).start;draw();
      notify('已更新本文链接，保存后写入磁盘');
    };
    update();document.body.append(panel);panel.showModal();
  };
}
// An image enclosed by a link has two independent destinations. Only
// replace complete inline images that the parser can round-trip alone.
function rebaseWorkspacePictures(text,before,after,folder){
  if(!folder&&before.current.join('/')===after.current.join('/'))return [];
  const page=document.createElement('template'),changes=[];
  for(const [start,end] of call({op:'imageRanges',text,inline:state.inline})){
    const was=text.slice(start,end);
    const rows=call({op:'render',text:was,inline:state.inline});
    if(rows.length!==1)continue;
    page.innerHTML=rows[0].html;
    const images=page.content.querySelectorAll('img');
    if(images.length!==1)continue;
    const originalPath=images[0].dataset.path;
    if(!originalPath||originalPath.length>4096||/^(?:\/|[a-z][\w.+-]*:)/i.test(originalPath)||
       /[?#]/.test(originalPath))continue;
    const newPath=rebaseDocumentPath(originalPath,before,after,folder);
    if(!newPath||originalPath===newPath)continue;
    const next=rewrittenPicture(was,newPath);
    if(!next||was===next)continue;
    const ranges=call({op:'imageRanges',text:next,inline:state.inline});
    if(ranges.length===1&&ranges[0][0]===0&&ranges[0][1]===next.length){
      changes.push({start,end,was,next,originalPath,newPath});
    }
  }
  return changes;
}
function rebaseDocumentPath(raw,before,after,folder){
  const path=before.current.slice(0,-1),base=after.current.slice(0,-1);
  for(const token of raw.split('/')){
    if(token==='.')continue;
    if(token==='..'){if(!path.length)return;path.pop();continue}
    let name;
    try{name=decodeURIComponent(token)}catch{return}
    if(!name||name.trim()!==name||name.startsWith('.')||name==='~'||/[\/\\:?\p{Cc}]/u.test(name))return;
    path.push(name);
  }
  const from=before.target;
  const hit=from.every((name,i)=>name===path[i])&&(folder||path.length===from.length);
  if(!hit&&before.current.slice(0,-1).join('/')===base.join('/'))return;
  const dest=hit?[...after.target,...path.slice(from.length)]:path;
  if(dest.some(name=>name.startsWith('.')||name==='~'||/[\/\\:?\p{Cc}]/u.test(name)))return;
  let i=0;
  while(i<base.length&&i<dest.length-1&&dest[i]===base[i])i++;
  const up=base.length-i;
  const relative='../'.repeat(up)+dest.slice(i).map(name=>encodeURIComponent(name).replace(/[()']/g,
    c=>'%'+c.charCodeAt(0).toString(16))).join('/');
  const next=(!up&&raw.startsWith('./')?'./':'')+relative;
  return next.length<=4096?next:undefined;
}
resetHooks.push(()=>$('#workspace-references')?.remove());
