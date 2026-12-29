// Render only a complete fenced block. The Rust parser emits a closed set of
// SVG primitives. Markdown, user attributes and external resources are never
// interpreted by a diagram runtime.
const diagramPreview=(()=>{
  let enabled=true;
  try{enabled=localStorage.getItem('rillmark.diagrams')!=='off'}catch{}
  const supported=name=>/^(mermaid|flow|sequence)$/i.test(name);
  function render(language,source){
    const html=diagramPreferences.render(language,source);
    const panel=document.createElement('div');
    panel.className='diagram-view';
    panel.innerHTML=html;
    const svg=panel.firstElementChild;
    if(svg.dataset.theme)panel.classList.add('diagram-themed');
    // Fit modest widths to the page without shrinking a wide chart to an
    // unreadable thumbnail on a phone. The rest is horizontally scrollable.
    panel.style.setProperty('--diagram-floor',Math.round(+svg.getAttribute('width')*.83)+'px');
    return panel;
  }
  function refresh(){
    for(const row of blocks){
      if(row.kind==='code'&&row.node?.isConnected&&row.node.querySelector('.diagram-toggle')){
        update(row.node,row,state.text.slice(row.start,row.end));
      }
    }
  }
  function update(node,b,text){
    const bar=node.querySelector(':scope > .fence-tools');
    const info=completeFence(text);
    bar?.querySelector('.diagram-export')?.remove();
    node.querySelector(':scope > .diagram-view')?.remove();
    const pre=node.querySelector(':scope > pre');
    if(pre)pre.hidden=false;
    node.classList.remove('diagram-active');
    if(!bar||!info||!supported(info.language))return;
    let button=bar.querySelector('.diagram-toggle');
    if(!button){
      button=document.createElement('button');
      button.className='diagram-toggle';button.type='button';
      button.textContent='图表';
      button.title='切换图表预览，保留代码';
      button.onmousedown=e=>e.preventDefault();
      button.onclick=()=>{
        enabled=!enabled;
        try{localStorage.setItem('rillmark.diagrams',enabled?'on':'off')}catch{}
        refresh();
      };
      const options=document.createElement('button');
      options.className='diagram-options';options.type='button';
      options.textContent='图表设置';
      options.onmousedown=e=>e.preventDefault();
      options.onclick=()=>diagramPreferences.open(refresh);
      bar.prepend(button,options);
    }
    button.setAttribute('aria-pressed',String(enabled));
    if(!enabled)return;
    const code=pre?.querySelector('code')?.textContent??text.slice(info.body,info.close);
    try{
      const panel=render(info.language,code);
      button.after(diagramExportControl(info.language,code,panel));
      bar.before(panel);
      if(pre){
        node.classList.add('diagram-active');
        pre.hidden=true;
      }
    }catch(error){
      const hint=document.createElement('div');
      hint.className='diagram-view diagram-error';
      hint.textContent='图表预览 · '+error.message;
      bar.before(hint);
    }
  }
  hooks.mount.push((node,b)=>{
    if(b.kind==='code')update(node,b,state.text.slice(b.start,b.end));
  });
  hooks.update.push(field=>{
    if(active.block.kind==='code')update(active.node,active.block,field.value);
  });
  return article=>{
    if(!enabled)return;
    for(const code of article.querySelectorAll('pre > code[class]')){
      const language=code.className.match(/^language-(\w+)$/)?.[1];
      if(!supported(language))continue;
      try{
        const panel=render(language,code.textContent);
        const svg=panel.firstElementChild;
        const margin=svg.dataset.align==='left'?'1em auto 1em 0':svg.dataset.align==='right'?'1em 0 1em auto':'1em auto';
        svg.style.cssText='display:block;margin:'+margin+';max-width:100%;height:auto;break-inside:avoid';
        code.parentElement.replaceWith(svg);
      }catch{/* Keep the original, escaped source if preview is unavailable. */}
    }
  };
})();
function projectDiagrams(article){diagramPreview(article)}
