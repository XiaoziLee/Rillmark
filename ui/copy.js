// Re-render the selected Markdown. Never put live editor controls, hidden
// source, WebView paths or event listeners on the HTML clipboard.
function copyRepresentations(markdown,unstyled=false){
  const root=document.createElement('div');
  root.innerHTML=call({op:'render',text:markdown,inline:state.inline,tags:equationTags}).map(b=>b.html).join('');
  for(const img of root.querySelectorAll('img')){
    const path=img.dataset.path;
    if(/^data:image\/(png|jpeg|gif|webp);base64,[a-z0-9+/]+={0,2}$/i.test(path)){
      img.removeAttribute('data-path');img.src=path;
    }else img.replaceWith(img.alt);
  }
  for(const box of root.querySelectorAll('input'))box.replaceWith(box.checked?'☑ ':'☐ ');
  for(const a of root.querySelectorAll('a')){
    const url=webActions.address(a.dataset.external);
    if(url)a.href=url.href;
    a.removeAttribute('data-external');
  }
  for(const node of root.querySelectorAll('*')){
    for(const attr of node.getAttributeNames()){
      if(attr==='id'||attr.startsWith('data-')||unstyled&&['class','style','color','face','size','bgcolor'].includes(attr))
        node.removeAttribute(attr);
    }
  }
  function readable(node){
    if(node.nodeType===Node.TEXT_NODE)return node.data;
    if(node.nodeType!==Node.ELEMENT_NODE)return '';
    if(node.localName==='br')return '\n';
    if(node.localName==='img')return node.alt;
    if(node.localName==='pre')return node.textContent.trimEnd()+'\n';
    const value=Array.from(node.childNodes,readable).join('');
    switch(node.localName){
      case 'td':case 'th':return value.trim()+'\t';
      case 'tr':return value.trim()+'\n';
      case 'li':return '• '+value.trim()+'\n';
      case 'blockquote':case 'p':case 'h1':case 'h2':case 'h3':case 'h4':case 'h5':case 'h6':
        return value.trimEnd()+'\n';
      default:return value;
    }
  }
  const plain=readable(root).replace(/\n{3,}/g,'\n\n').replace(/\n+$/,'');
  return {plain,html:root.innerHTML.trim(),markdown};
}
const copyAs=(()=>{
  let directed=null,keepMarkdown=true;
  const key='rillmark.plainMarkdown';
  try{keepMarkdown=localStorage.getItem(key)!=='0'}catch{}
  window.addClipboardPreference=panel=>{
      const preference=document.createElement('button');
      preference.id='clipboard-markdown';
      preference.textContent='复制时保留 Markdown';
      preference.title='普通复制到纯文本应用时使用 Markdown 源码。关闭后只复制阅读文字。';
      preference.setAttribute('aria-pressed',String(keepMarkdown));
      preference.onclick=()=>{
        keepMarkdown=!keepMarkdown;
        preference.setAttribute('aria-pressed',String(keepMarkdown));
        try{localStorage.setItem(key,keepMarkdown?'1':'0')}catch{}
      };
      panel.append(preference);
  };
  function write(clipboard,data,command){
    const rich=command==='both'||command==='unstyled';
    const content=command==='markdown'?{markdown:data}:copyRepresentations(data,command==='unstyled');
    const plain=rich?(command==='both'&&keepMarkdown?data:content.plain):content[command];
    clipboard.setData('text/plain',plain);
    if(rich){
      try{clipboard.setData('text/html',content.html)}catch{}
      if(command==='both'){
        try{clipboard.setData('text/markdown',data)}catch{}
        if(data.length<=512*1024)try{
          const rtf=call({op:'clipboardRtf',text:data,inline:state.inline});
          if(rtf)clipboard.setData('text/rtf',rtf);
        }catch{} // Unsupported clipboard types must not break plain or HTML copy.
      }
    }
  }
  document.addEventListener('copy',event=>{
    if(event.defaultPrevented||!event.clipboardData)return;
    const field=active?.field;
    const selected=field&&document.activeElement===field&&field.selectionStart!==field.selectionEnd;
    if(!directed&&(!selected||state.raw||['code','math','metadata'].includes(active.block.kind)))return;
    const data=directed?.data??field.value.slice(field.selectionStart,field.selectionEnd);
    if(!data||data.length>2*1024*1024)return;
    const command=directed?.format??'both';
    write(event.clipboardData,data,command);
    if(directed)directed.done=true;
    event.preventDefault();
  });
  function request(format,data){
    if(!data||data.length>2*1024*1024)return notify('请选取较短的内容再复制');
    directed={format,data,done:false};
    try{
      if(document.execCommand('copy')&&directed.done)notify('已复制');
      else notify('无法访问剪贴板，请用系统复制快捷键');
    }catch{notify('无法访问剪贴板，请用系统复制快捷键')}
    finally{directed=null}
  }
  // A remote selection can contain tens of thousands of paragraphs.
  // Keep synchronous clipboard work bounded, like the RTF writer.
  request.writeSelection=(clipboard,data)=>{
    let lines=1;
    if(data.length<=512*1024){
      for(let i=data.indexOf('\n');i>=0&&lines<=4096;i=data.indexOf('\n',i+1))lines++;
    }
    if(data.length>512*1024||lines>4096){
      if(!keepMarkdown)notify('选区较长，已按 Markdown 原文复制');
      return false;
    }
    write(clipboard,data,'both');
    return true;
  };
  return request;
})();
