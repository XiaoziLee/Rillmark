// Pagination needs a complete, stable document. Keep the virtual editor
// intact, and enforce a separate budget for the detached print projection.
function printBuffer(units=32*1024*1024,elements=150000,image=false){
  const chunks=[];
  const numbering=sectionNumbers.mode(),format=sectionNumbers.format();
  function reserve(chunk){
    units-=chunk.length;
    for(let i=chunk.indexOf('<');i>=0&&elements>=0;i=chunk.indexOf('<',i+1)){
      if(chunk[i+1]!=='/')elements--;
    }
    if(units<0||elements<0)throw Error(image?'单张图片排版内容过多，请缩小范围或改用分块 HTML':
      '整篇排版超过打印容量，请分章打印或导出分块 HTML');
  }
  // Print already owns the full, bounded article. Resolve labels from that
  // projection, before numbering, without imposing the sidebar catalog cap
  // on books with no contents marker. Retain only the requested indexes.
  function outline(article){
    const slots=article.querySelectorAll(':scope > div[data-rm-print-toc]');
    const links=article.querySelectorAll('a[data-heading]');
    const lookup=links.length?headingAnchors():null;
    const entries=[],next=sectionNumbers.counter();
    let titles=0,indexUnits=0;
    for(const h of article.querySelectorAll(':scope > :is(h1,h2,h3,h4,h5,h6)')){
      const level=+h.tagName[1],number=next(level);
      const caption=lookup||slots.length?headingCaption(h):'';
      const prefix=numbering==='off'?'':sectionNumbers.label(number,numbering,format);
      const id='rm-section-'+number.ordinal;
      reserve(' id="'+id+'"'+prefix.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;'));
      h.id=id;
      if(lookup&&(number.ordinal>20000||(indexUnits+=caption.length)>4*1024*1024))
        throw Error('文内标题链接索引过长，请缩小章节范围');
      lookup?.add(caption,id);
      if(prefix)h.prepend(prefix);
      if(slots.length){
        const title=prefix+(caption||'无标题');
        titles+=title.length;
        if(slots.length*number.ordinal>12000||slots.length*titles>2*1024*1024)
          throw Error('文内目录过长，请减少 [toc] 标记或缩小章节范围');
        entries.push({level,title});
      }
    }
    for(const link of links){
      const id=lookup.get(link.dataset.heading);
      if(id){
        reserve(' href="#'+id+'"');
        link.setAttribute('href','#'+id);
      }
      link.removeAttribute('data-heading');
    }
    if(slots.length){
      const html=projectContents.links(entries);
      for(const slot of slots){reserve(html);slot.outerHTML=html}
    }
  }
  return {
    write(chunk){
      reserve(chunk);
      chunks.push(chunk);
    },
    article(){
      const article=document.createElement('article');
      article.innerHTML=chunks.join('');
      chunks.length=0;
      outline(article);
      return article;
    }
  };
}
async function streamPrint(publish,range,image=false){
  if(!state.large||!flow.store||pageBusy||switching||composing||document.querySelector('dialog[open]'))return;
  const store=flow.store,box=document.createElement('dialog');
  box.id='stream-print-progress';
  box.setAttribute('aria-label','准备整篇打印');
  box.innerHTML='<strong>打印完整文稿</strong><progress></progress><output aria-live="polite"></output>'+
    '<small>使用打印与 PDF 设置。整篇打印需要同时排版全部内容，大文稿可能需要较长时间。</small>'+
    '<div><button autofocus>取消</button><button hidden>继续打印</button></div>';
  if(range){
    box.setAttribute('aria-label','准备按章打印');
    box.querySelector('strong').textContent='打印章节 · '+range.start.title;
    box.querySelector('small').textContent='只排版所选章节及下级标题。';
  }
  const meter=box.querySelector('progress'),label=box.querySelector('output');
  const [cancel,confirm]=box.querySelectorAll('button');
  if(image){
    box.setAttribute('aria-label','准备导出图片');
    box.querySelector('strong').textContent=range?'导出章节图片 · '+range.start.title:'导出整篇图片';
    box.querySelector('small').textContent='使用图片设置，不添加打印封面。单张图片最高 16,384 像素、最多 2,400 万像素。';
    confirm.textContent='继续导出';
  }
  let cancelled=false,release,interrupt,html;
  const abort=()=>new DOMException('已取消打印','AbortError');
  const stop=()=>{cancelled=true;cancel.disabled=true;release?.();interrupt?.(abort())};
  const current=()=>!cancelled&&box.open&&flow.store===store&&pageBusy;
  const check=()=>{if(!current())throw abort()};
  const reset=()=>{stop();box.close();box.remove()};
  const progress=phase=>(done,total)=>{
    meter.max=total*2;meter.value=phase*total+done;
    label.textContent=(phase?'正在排版正文':'正在读取标题')+' · '+Math.floor(100*meter.value/meter.max)+'%';
  };
  box.oncancel=e=>{e.preventDefault();stop()};
  cancel.onclick=stop;
  document.body.append(box);box.showModal();
  lockPage(true);
  pageReset.push(reset);
  async function prepare(){
    await new Promise(resolve=>setTimeout(resolve,0));check();
    const prefix=image?'':await htmlExportOptions.prefix(store,check);
    // Rasterization needs an additional SVG + canvas. Cap markup before
    // parsing and cap plain text before any synchronous browser layout.
    const buffer=image?printBuffer(8*1024*1024,16000,true):printBuffer();
    html=streamHtml(state.name,'',buffer.write,true,check,false,true);
    await streamExport.blocks(store,html.inspect,check,progress(0),html.inspectBlock,range);
    check();html.prepare();
    const literal=await streamExport.blocks(store,html.project,check,progress(1),html.openBlock,range);
    await html.footer();check();
    label.textContent='正在核对图片和公式…';
    await new Promise(resolve=>setTimeout(resolve,0));check();
    const article=buffer.article();
    if(!article.childElementCount)throw Error(image?'没有可导出的正文':'没有可打印的正文');
    if(image&&article.textContent.length>1024*1024)
      throw Error('单张图片文字过多，请缩小范围或改用分块 HTML');
    printExportOptions.breaks(article,!image);
    if(!image)printDocumentFields.snapshot(article,prefix);
    let missing=html.images;
    for(const img of article.querySelectorAll('img')){
      check();
      try{
        if(!img.src.startsWith('data:image/'))throw Error();
        await img.decode();
      }catch{
        missing++;
        img.replaceWith(document.createTextNode(img.alt||'图片'));
      }
    }
    if(article.querySelector('math')&&document.fonts)
      await document.fonts.load('18px "Latin Modern Math"').catch(()=>[]);
    check();
    if(literal||missing){
      meter.hidden=true;
      label.id='stream-print-warning';
      box.setAttribute('aria-describedby',label.id);
      label.textContent=[literal&&literal+' 个超长块将在'+(image?'图片':'打印稿或 PDF')+'中直接显示源码，可能包含隐藏注释或本地文件路径',
        missing&&missing+' 处图片将显示替代文字'].filter(Boolean).join('。')+'。';
      if(image&&literal)confirm.textContent='保留源码并导出图片';
      confirm.hidden=false;
      cancel.focus();
      await new Promise(resolve=>{release=resolve;confirm.onclick=resolve});
      check();
      box.removeAttribute('aria-describedby');
      label.removeAttribute('id');
    }
    return article;
  }
  try{
    const interrupted=new Promise((_,reject)=>{interrupt=reject});
    const article=await Promise.race([prepare(),interrupted]);
    check();
    if(image){
      label.textContent='正在绘制图片…';
      confirm.hidden=true;meter.hidden=true;
      await new Promise(resolve=>setTimeout(resolve,0));check();
      await Promise.race([publish(article,()=>current()&&!switching&&pendingSave===null),interrupted]);
      return;
    }
    box.close();
    // Unlock updates the editor title. Set the print-specific PDF title
    // afterwards, so it survives the hand-off to the system dialog.
    lockPage(false);
    publish(article);
  }catch(error){
    const action=image?'导出图片':'打印';
    const hint=image&&/过长|过多/.test(error.message)?'。请在导出范围中选择较小章节':'';
    if(store===flow.store)notify(error.name==='AbortError'?'已取消'+action:'无法'+action+' · '+error.message+hint);
  }finally{
    html?.release();
    const slot=pageReset.indexOf(reset);
    if(slot!==-1)pageReset.splice(slot,1);
    box.close();box.remove();
    if(store===flow.store&&pageBusy)lockPage(false);
  }
}
