// Only desktop print projections opt into inert link annotations. The print
// driver chooses the real page and PDF coordinates. Never estimate either
// from screen geometry or keep a detached copy of the article in memory.
const printPdf=(()=>{
  let enabled=false,depth=6,pending=null;
  hooks.start.push(()=>resetHooks.push(()=>{enabled=false;depth=6;pending=null}));

  function save(){
    if(!pending||!desktop)return;
    send('pdfCopy',{plan:pending});
  }
  function mount(panel){
    if(!desktop)return;
    const label=document.createElement('label');
    label.className='export-check';
    const checkbox=document.createElement('input');
    checkbox.name='pdfCopy';checkbox.type='checkbox';checkbox.checked=enabled;
    label.append(checkbox,'生成带标题书签和文稿属性的 PDF 副本');
    const levels=document.createElement('label');
    const select=document.createElement('select');
    select.name='pdfDepth';
    const labels=['不生成书签，仅写文稿属性','仅一级标题','一级至二级标题','一级至三级标题',
      '一级至四级标题','一级至五级标题','全部标题'];
    for(let n=6;n>=0;n--)select.add(new Option(labels[n],String(n)));
    select.value=String(depth);select.disabled=!enabled;
    checkbox.onchange=()=>{select.disabled=!checkbox.checked};
    levels.append('书签层级',select);
    const help=document.createElement('p');
    help.textContent='书签层级不影响正文。应用后，先用系统打印保存全部页面。再从导出菜单选择“生成 PDF 副本”，选取刚保存的 PDF 并另取新文件名。仅限支持保留链接的打印方式，最多 128 MiB。';
    panel.append(label,levels,help);
    return {
      reset(){checkbox.checked=false;select.value='6';select.disabled=true},
      apply(){
        enabled=checkbox.checked;
        const next=/^[0-6]$/.test(select.value)?Number(select.value):6;
        if(!enabled||next!==depth)pending=null;
        depth=next;
      }
    };
  }

  function prepare(article,fields){
    pending=null;
    if(!desktop||!enabled)return;
    const encoder=new TextEncoder();
    if(Object.values(fields).some(value=>value.includes('\0')||encoder.encode(value).length>2048)){
      notify('文稿信息过长或无效，本次仅供普通打印');return;
    }
    const headings=[],nodes=[];
    let bytes=0;
    for(const node of article.querySelectorAll('h1,h2,h3,h4,h5,h6')){
      const level=Number(node.tagName[1]);
      if(level>depth)continue;
      const title=headingCaption(node);
      if(!title)continue;
      const len=encoder.encode(title).length;
      bytes+=len;
      if(title.includes('\0')||len>4096||bytes>4*1024*1024||headings.length>=20000){
        notify('标题过长或过多，本次仅供普通打印。可尝试按章节打印');return;
      }
      headings.push({level,title});
      nodes.push(node);
    }
    // Even metadata-only copies must match the user's last print job.
    if(!nodes.length)nodes.push(article);
    const stamp=Array.from(crypto.getRandomValues(new Uint8Array(16)),
      b=>b.toString(16).padStart(2,'0')).join('');
    for(const [index,node] of nodes.entries()){
      const marker=document.createElement('a');
      marker.tabIndex=-1;
      marker.setAttribute('aria-hidden','true');
      marker.href='urn:rillmark:print:'+stamp+':'+index;
      marker.style.cssText='position:absolute;display:block;width:1px;height:1px;top:0;left:0;color:transparent;font-size:1px;line-height:1px;pointer-events:none';
      node.style.position='relative';
      node.append(marker);
    }
    pending={stamp,fields,headings};
  }
  return {mount,prepare,available:()=>!!pending,save};
})();
