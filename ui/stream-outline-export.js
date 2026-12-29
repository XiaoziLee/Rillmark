// Build the link catalog from the same complete Markdown blocks as the
// second pass. Never retain file contents, rendered HTML or image data.
function streamExportOutline(numbering,format,notes,optional=false){
  const entries=[],count=sectionNumbers.counter();
  const flat=sidebarOutline.flat;
  const shell=document.createElement('template');
  let lookup=headingAnchors(),expected=0;
  let units=0,cursor=0,contents,markers=0;
  function heading(block){
    shell.innerHTML=block.html;
    const el=shell.content.firstElementChild;
    if(!el||!/^H[1-6]$/.test(el.tagName))throw Error('无法读取标题');
    const label=notes&&block.html.includes('data-label=')?el.cloneNode(true):el;
    if(label!==el)notes(label);
    return {caption:headingCaption(label),level:+el.tagName[1]};
  }
  const pending=[];
  let retained=0;
  // Only bare HTML has no sidebar, prefix or other dependency on a full
  // heading catalog. Keep stable ordinal IDs if that catalog outgrows its
  // budget. A late reference definition may still need it on pass two.
  function tooLarge(){
    throw Error('大纲超过 12,000 项或标题合计过长，请选择分块渲染');
  }
  function requireIndex(){
    if(!lookup)tooLarge();
    optional=false;
  }
  function overflow(){
    if(!optional)tooLarge();
    pending.length=entries.length=0;
    lookup=null;
  }
  function stage(item,weight){
    if(pending.length>=12000||(retained+=weight)>1024*1024)
      return overflow();
    pending.push(item);
  }
  function collect(block){
    if(block.kind!=='heading')return;
    expected++;
    if(!lookup)return;
    const value=heading(block);
    stage(value,value.caption.length);
  }
  function defer(source,at){
    expected++;
    if(lookup)stage({source,at},source.length);
  }
  function prepare(render){
    for(const item of pending){
      const value=item.at===undefined?item:heading(render(item.source,item.at)[0]);
      append(value);
    }
    pending.length=0;
  }
  function append({caption,level}){
    const number=count(level);
    const label=numbering==='off'?'':sectionNumbers.label(number,numbering,format);
    const title=label+(caption||'无标题');
    units+=title.length;
    if(entries.length>=12000||units>1024*1024)return overflow();
    const id='rm-section-'+number.ordinal;
    lookup.add(caption,id);
    entries.push({caption,level,title,id,label});
  }
  function body(){
    requireIndex();
    if(!entries.length)return '<body>';
    const doc=document.implementation.createHTMLDocument(),article=doc.createElement('article');
    for(const entry of entries){
      const h=doc.createElement('h'+entry.level);
      h.textContent=entry.title;
      article.append(h);
    }
    htmlExportOptions.outline(doc,article,flat);
    return '<body class="with-outline">'+doc.body.innerHTML;
  }
  function project(text,block){
    if(block.kind==='heading'){
      if(!lookup){
        if(++cursor>expected||!/^<h[1-6]>/.test(block.html))
          throw Error('导出时文稿标题发生变化，请重试');
        return block.html.replace('>',' id="rm-section-'+cursor+'">');
      }
      const item=entries[cursor++],{caption,level}=heading(block);
      if(!item||item.caption!==caption||item.level!==level)
        throw Error('导出时文稿标题发生变化，请重试');
      const h=shell.content.firstElementChild;
      h.id=item.id;
      if(item.label)h.prepend(item.label);
      return shell.innerHTML;
    }
    if(projectContents.isMarker(text,block)){
      requireIndex();
      markers++;
      if(markers*entries.length>12000||markers*units>2*1024*1024)
        throw Error('文内目录重复过多，请减少目录标记或选择分块渲染');
      return contents??=projectContents.links(entries);
    }
  }
  function resolve(node){
    for(const a of node.querySelectorAll('a[data-heading]')){
      requireIndex();
      const id=lookup.get(a.dataset.heading);
      if(id)a.setAttribute('href','#'+id);
    }
  }
  function finish(){
    if(pending.length||cursor!==expected)throw Error('导出时文稿标题发生变化，请重试');
  }
  return {collect,defer,prepare,requireIndex,body,project,resolve,finish};
}

function editStreamOutline(run){
  if(!state.large||switching||pageBusy||composing||document.querySelector('dialog[open]'))return;
  const owner=flow.store,box=document.createElement('dialog');
  box.id='stream-outline-settings';
  box.setAttribute('aria-label','导出带大纲的 HTML');
  box.innerHTML='<form method="dialog"><strong>导出带大纲的 HTML</strong>'+
    '<p>先读取整篇文稿的标题，再分段写出正文。侧边大纲、文中的 [toc] 和标题链接均可离线跳转。</p>'+
    '<label><input type="checkbox" name="images">嵌入本地图片和已加载的网络图片</label>'+
    '<small>不勾选时显示图片说明。超长块可能保留源码，分享前请检查本地路径及注释。</small>'+
    '<div><button type="button">取消</button><button type="submit">导出</button></div></form>';
  box.querySelector('[type=button]').onclick=()=>box.close();
  box.onclose=()=>box.remove();
  box.querySelector('form').onsubmit=e=>{
    e.preventDefault();
    const embed=box.querySelector('[name=images]').checked;
    box.close();box.remove();
    if(!switching&&!pageBusy&&flow.store===owner)run({embed});
  };
  document.body.append(box);box.showModal();
}
