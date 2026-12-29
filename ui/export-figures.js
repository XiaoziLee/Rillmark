// Generate PNGs only from the local data-language renderer. Never use a
// document image, a URL, a custom SVG or any existing editor DOM node.
function pandocFigures(form){
  const check=form.elements.convertDiagrams,group=check.closest('label');
  const format=form.elements.format;
  const supported=()=>['docx','epub'].includes(format.value);
  const hasDiagram=/^ {0,3}(?:\x60{3,}|~{3,})[ \t]*(mermaid|sequence|flow)(?:[ \t]|$)/mi.test(state.text);
  function update(){group.hidden=check.disabled=!hasDiagram||!supported()}
  try{check.checked=localStorage.getItem('rillmark.diagrams')!=='off'}catch{}
  // Presets may change the format programmatically inside the same event.
  form.addEventListener('change',()=>queueMicrotask(update));update();
  let busy=false;
  return async (settings,coverPng)=>{
    if(busy||!form.closest('dialog')?.open)return;
    const box=form.closest('dialog'),text=state.text,kind=format.value;
    const message={format:kind,text,...(Object.keys(settings).length?{settings}:{})};
    if(kind==='epub'&&coverPng)message.coverPng=coverPng;
    if(!check.checked||!hasDiagram||!supported()){
      box.close();send('exportDocument',message);return;
    }
    const owner=fileInfo,id=documentId;
    const fresh=()=>box.open&&fileInfo===owner&&documentId===id&&!state.large&&
      !pageBusy&&!switching&&!composing&&!pendingSave&&state.text===text;
    const submit=form.querySelector('[type=submit]');
    const label=submit.textContent;
    const disabled=[...form.elements].filter(n=>!n.disabled&&n!==form.querySelector('.export-actions [type=button]'));
    try{
      busy=true;
      for(const item of disabled)item.disabled=true;
      submit.textContent='正在准备图表…';
      const figures=[];
      let encoded=0;
      for(const block of call({op:'render',text,inline:state.inline,tags:equationTags})){
        if(block.kind!=='code')continue;
        const part=text.slice(block.start,block.end);
        const fence=completeFence(part);
        const language=fence?.language.toLowerCase();
        if(!['mermaid','flow','sequence'].includes(language))continue;
        const template=document.createElement('template');
        template.innerHTML=block.html;
        const code=template.content.querySelector('pre > code');
        if(!code)continue;
        const source=code.textContent.replace(/\n$/,'');
        let xml;
        try{xml=diagramPreferences.render(language,source)}
        catch{continue} // Unsupported syntax remains an ordinary fenced block.
        if(figures.length===64)throw Error('一次最多导出 64 张图表，请拆分文稿或关闭图表转换');
        const png=await diagramBase64(await diagramRaster(xml,'image/png'));
        if(!fresh())break;
        encoded+=png.length;
        if(encoded>12*1024*1024)throw Error('图表编码超过 12 MiB，请拆分文稿或关闭图表转换');
        figures.push({language,source,png});
      }
      if(!fresh()){
        if(box.open)notify('文稿已变化，请重新导出');
        return;
      }
      if(figures.length)message.diagrams=figures;
      box.close();send('exportDocument',message);
    }catch(e){
      if(box.open)notify(e.message);
    }finally{
      busy=false;
      submit.textContent=label;
      for(const item of disabled)item.disabled=false;
    }
  };
}
