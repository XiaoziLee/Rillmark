// Render only complete blocks, reusing the source renderer and the regular
// export stylesheet. No live editor nodes, scripts, paths or external URLs
// are copied into the independent document.
function streamHtml(name,style,write,embed=false,check=()=>{},indexed=false,printing=false,media){
  const escape=text=>text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  const syntax={...exportSyntax(),fragment:true},inline=state.inline;
  // null requests semantic HTML. An empty stylesheet is also used by
  // the print/image projections, which still need inline layout rules.
  const styled=style!==null;
  // The detached print buffer can resolve links against its final headings.
  // A streamed HTML file cannot revisit earlier bytes and still uses the
  // first-pass catalog for a sidebar or an unstyled document.
  const buffered=printing&&styled&&!indexed;
  const numbers=sectionNumbers.counter(),numbering=styled?sectionNumbers.mode():'off',numberFormat=sectionNumbers.format();
  const notes=streamHtmlNotes();
  const outline=indexed||!styled?streamExportOutline(numbering,numberFormat,notes.caption,!styled):null;
  const references=referenceDefinitions();
  const equations=streamEquations(inline,syntax,references);
  function inspectMarkup(html){
    notes.collect(html);
    if(!styled&&/<a\b[^>]*\bdata-heading=/.test(html))outline.requireIndex();
    return html;
  }
  function inspect({text,literal}){
    if(literal)return;
    references.collect(text);
    const positions=equations.collect(text);
    if(!outline&&!text.includes('[^'))return;
    for(const block of equations.plain(text)){
      if(block.kind!=='metadata'&&block.kind!=='reference')inspectMarkup(block.html);
      if(!styled&&projectContents.isMarker(text,block))outline.requireIndex();
      if(!outline||block.kind!=='heading')continue;
      const at=positions.get(block.start);
      if(at===undefined&&!block.html.includes('data-label=')&&!text.slice(block.start,block.end).includes('['))outline.collect(block);
      else outline.defer(text.slice(block.start,block.end),at??0);
    }
  }
  function prepare(){
    notes.prepare();
    equations.prepare();
    outline?.prepare(equations.render);
  }
  let literalOpen=false,images=0,tail='';
  let bytes=0,attempts=0,included=0;
  async function attach(img){
    // Resolve one image at a time. The preview loader owns directory consent,
    // path normalization, the raster allowlist and decode validation.
    if(!embed||attempts>=256||bytes>=32*1024*1024)return false;
    const path=img.dataset.path;
    if(!path)return false;
    // A document-scoped preview is already decoded. A plain export and a
    // cache miss must never acquire an image or initiate a network lookup.
    const external=/^(?:https?:|\/\/)/i.test(path.trim());
    const preview=external?remotePictures.cached(path):null;
    if(external&&!preview)return false;
    attempts++;
    check();
    let src;
    try{src=preview??await imageView.resolve(path)}catch{}
    check();
    if(!src||bytes+src.length>32*1024*1024)return false;
    bytes+=src.length;
    included++;
    img.setAttribute('src',src);
    if(!printing)img.setAttribute('loading','lazy');
    return true;
  }
  // Keep a multi-megabyte unbroken line out of the browser's initial text
  // layout. Each independently paintable span retains the original text.
  function sourceRuns(text,ending){
    const source=tail+text;
    let out='',pos=0;
    while(pos+4096<=source.length){
      const newline=source.lastIndexOf('\n',pos+4095);
      let end=newline>=pos?newline+1:pos+4096;
      if(/[\udc00-\udfff]/.test(source.charAt(end)))end++;
      out+='<span>'+escape(source.slice(pos,end))+'</span>';
      pos=end;
    }
    tail=source.slice(pos);
    if(ending&&tail){
      out+='<span>'+escape(tail)+'</span>';
      tail='';
    }
    return out;
  }
  let endnote='';
  async function header(options){
    const doc=document.implementation.createHTMLDocument(),article=doc.createElement('article');
    doc.head.replaceChildren();
    const inserts=htmlExportOptions.metadata(doc,article,name,options?.fields??{});
    endnote=inserts.footer??'';
    check();
    const sheet=styled?'<style>'+style+'\n'+(options?.css??'')+
      // A one-pass export may encounter its first equation in the last block.
      // Emit the self-contained face once. Only math triggers font loading.
      '\n'+$('#math-typesetting').textContent+'\n'+
      'pre.stream-source code{display:block}'+
      'pre.stream-source span{display:block;content-visibility:auto;contain-intrinsic-size:auto 480px}'+
      (media?'audio,video{max-width:100%;max-height:85vh}':'')+
      (outline?htmlExportOptions.outlineCSS:'')+'</style>':'';
    await write('<!doctype html>\n<html lang="zh-CN"><head><meta charset="utf-8">'+
      '<meta name="viewport" content="width=device-width, initial-scale=1">'+
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; '+
      (media?'media-src data:; ':'')+
      (embed?'img-src data:; ':'')+
      (styled?'style-src \'unsafe-inline\'; font-src data:; ':'')+
      'base-uri \'none\'; form-action \'none\'">'+
      doc.head.innerHTML+sheet+'</head>'+
      (styled&&outline?outline.body():'<body>')+'<article>\n'+(inserts.header??''));
  }
  async function project({text,first,literal,ending}){
    if(literal){
      const opening=literalOpen?'':'<pre class="stream-source"><code>';
      literalOpen=!ending;
      await write(opening+sourceRuns(text,ending)+(ending?'</code></pre>\n':''));
      return;
    }
    const rendered=equations.render(text);
    const html=rendered.map(block=>{
      if(block.kind==='reference')return '';
      // Front matter is document metadata only at the start of the file.
      if(block.kind==='metadata')return first?'':'<pre>'+escape(text.slice(block.start,block.end))+'</pre>';
      if(printing&&block.kind==='html')return printExportOptions.blockHTML(block,text);
      if(buffered)return projectContents.isMarker(text,block)?'<div data-rm-print-toc></div>':block.html;
      if(outline)return outline.project(text,block)??block.html;
      if(numbering!=='off'&&block.kind==='heading'){
        return block.html.replace(/^<h([1-6])>/,(_,level)=>_+escape(sectionNumbers.label(numbers(+level),numbering,numberFormat)));
      }
      return block.html;
    }).join('\n');
    if(html)await write(await clean(html)+'\n');
  }
  async function clean(html){
    const diagrams=/language-(?:mermaid|flow|sequence)"/i.test(html);
    const links=!printing&&html.includes('data-equation=');
    const footnotes=html.includes('data-label=');
    const unstyle=!styled&&/\sstyle\s*=/i.test(html);
    if(unstyle||footnotes||links||diagrams||(syntax.preserveSpaces&&html.includes('  '))||/<img\b|data-heading=|data-media-path=|data-path=|data-document=|data-external=|data-comment=/.test(html)){
      const template=document.createElement('template');
      template.innerHTML=html;
      if(syntax.preserveSpaces)projectSpaces(template.content,true);
      media?.project(template.content);
      stripDocumentPaths(template.content);
      outline?.resolve(template.content);
      if(links)equations.links(template.content);
      if(footnotes)notes.project(template.content);
      if(diagrams)projectDiagrams(template.content);
      if(!styled)htmlExportOptions.unstyle(template.content);
      template.content.querySelectorAll('.markdown-comment').forEach(node=>node.remove());
      for(const img of template.content.querySelectorAll('img')){
        if(embed&&await attach(img))continue;
        images++;
        const label=document.createElement('span');
        label.className='image-missing';
        label.textContent=img.getAttribute('alt')||'图片';
        img.replaceWith(label);
      }
      for(const el of template.content.querySelectorAll('[data-heading],[data-path]')){
        if(!buffered)el.removeAttribute('data-heading');
        el.removeAttribute('data-path');
      }
      html=template.innerHTML;
    }
    return html;
  }
  function openBlock(buffer,limit,kind){
    if(kind==='code')return streamExportFence(buffer,async (body,first,done,language)=>{
      const attr=language?' class="language-'+language+'"':'';
      const open=first?'<pre class="stream-source stream-code"><code'+attr+'>':'';
      await write(open+sourceRuns(body,done)+(done?'</code></pre>\n':''));
    });
    if(kind!=='table')return;
    return streamHtmlTable(buffer,limit,text=>equations.plain(text)[0],clean,write,
      (block,text)=>mathCandidate(text,inline)?equations.render(text)[0]:block);
  }
  function inspectBlock(buffer,limit,kind){
    if(kind==='code')return streamExportFence(buffer);
    if(kind!=='table')return;
    return streamHtmlTable(buffer,limit,text=>equations.plain(text)[0],inspectMarkup,()=>{},
      (block,text)=>{equations.collect(text);return block});
  }
  async function footer(){
    equations.finish();
    notes.finish();
    media?.finish();
    outline?.finish();
    if(literalOpen)throw Error('未完成超长块的导出');
    if(!printing)await write(endnote+'</article></body></html>');
  }
  return {header,project,footer,openBlock,inspect,inspectBlock,prepare,release:equations.release,get images(){return images},get included(){return included}};
}
