// Render the current Markdown again, including the unfinished active block.
// Never copy the live editor DOM, its controls, or the WebAssembly bootstrap.
hooks.start.push(() => {
  const style = [
    'body{margin:0;color:#303234;background:white;font:18px/1.75 system-ui,sans-serif}',
    'article{max-width:800px;margin:auto;padding:3em 5vw;overflow-wrap:anywhere}',
    'h1,h2,h3,h4,h5,h6{font-weight:650;line-height:1.3;letter-spacing:-.02em;margin:1.6em 0 .6em}',
    'h1,h2{padding-bottom:.25em;border-bottom:1px solid #e6e8e8}',
    'article>:first-child{margin-top:0}p,ul,ol,pre,blockquote,table{margin:0 0 1em}',
    'a{color:#217464;text-decoration:underline;text-underline-offset:3px}',
    'u{text-underline-offset:.16em}kbd{display:inline-block;padding:.08em .42em;font:.83em/1.45 ui-monospace,monospace;border:1px solid #d8dcdc;border-bottom-width:2px;border-radius:5px;background:#f5f7f7}',
    '.doc-toc{margin:1em 0}.doc-toc ul{list-style:none;margin:0;padding-inline-start:1.1em}.doc-toc>ul{padding:0}',
    'blockquote{border-left:4px solid #e6e8e8;color:#68716f;padding-left:1em}',
    '.markdown-alert-note{--notice:#1769bd}.markdown-alert-tip{--notice:#147542}.markdown-alert-important{--notice:#7744c0}.markdown-alert-warning{--notice:#8a5c00}.markdown-alert-caution{--notice:#c52e36}',
    'blockquote.markdown-alert{padding:.6em 1em;border-color:var(--notice);color:inherit;background:color-mix(in srgb,var(--notice) 5%,white)}.markdown-alert>:last-child{margin-bottom:0}.markdown-alert-title{display:flex;align-items:center;gap:.45em;font-weight:650;color:var(--notice);margin-bottom:.35em;break-after:avoid}',
    'table{width:100%;border-collapse:collapse;font-size:.94em}th,td{border:1px solid #d8dcdc;padding:.35em .7em;text-align:left}',
    'tbody tr:nth-child(even),pre,code{background:#f5f7f7}',
    'pre,code{font: .9em/1.65 ui-monospace,monospace;border-radius:5px;padding:.16em .32em}',
    'pre{white-space:pre-wrap;padding:1em}pre code{font:inherit;padding:0}',
    'input{accent-color:#217464}li:has(>input[type=checkbox]){list-style:none;margin-left:-1.35em}',
    'img{max-width:100%;height:auto;vertical-align:middle}p>img:only-child{display:block;margin:auto}',
    'hr{border:0;height:2px;background:#e6e8e8}.image-missing{color:#68716f}',
    'aside.footnote{font-size:.9em;border-left:2px solid #e6e8e8;padding:.25em .8em;margin:.6em 0}aside.footnote>p:first-of-type{display:inline;margin-left:.5em}.footnote-back{margin-left:.3em}',
    '@media print{body{font-size:11pt}article{max-width:none;padding:0}h1,h2,h3,h4,h5,h6{break-after:avoid}tr,img,math{break-inside:avoid}math[display=block]{overflow:visible}img{max-height:80vh}}'
  ].join('\n');

  function unavailable(img) {
    const badge = document.createElement('span');
    badge.className = 'image-missing';
    badge.textContent = '图片不可用 · ' + (img.alt || '无替代文字');
    img.replaceWith(badge);
  }

  async function includeImages(article) {
    if (!article.querySelector('img')) return;
    // The existing image loader is the single authority for the native path
    // policy and the raster allowlist. No editor checkboxes are enabled here.
    hooks.mount.forEach(fn => fn(article, {kind:'export', html:''}));
    const pending = () => article.querySelector('img[data-path]:not([src])');
    if (pending()) {
      await new Promise(resolve => {
        const done = () => { observer.disconnect(); clearTimeout(timer); resolve(); };
        const observer = new MutationObserver(() => { if (!pending()) done(); });
        const timer = setTimeout(done, 4000);
        observer.observe(article,{subtree:true, childList:true, attributes:true, attributeFilter:['src']});
      });
    }
    for (const badge of article.querySelectorAll('.image-missing')) badge.removeAttribute('title');
    let bytes = 0;
    await Promise.all(Array.from(article.querySelectorAll('img'), async img => {
      const src = img.getAttribute('src');
      if (!src || !src.startsWith('data:image/')) return unavailable(img);
      bytes += src.length;
      if (bytes > 32*1024*1024) throw new Error('图片合计超过 32 MiB，请缩小后导出');
      img.removeAttribute('data-path');
      img.removeAttribute('draggable');
      img.removeAttribute('decoding');
      img.onerror = null;
      try { await img.decode(); } catch { unavailable(img); }
    }));
  }

  function snapshot(print=false,media) {
    const article = document.createElement('article');
    const syntax=exportSyntax();
    const blocks = call({op:'render',text:state.text,inline:state.inline,tags:equationTags,syntax});
    projectContents(state.text, blocks);
    article.innerHTML = blocks
      .filter(b => b.kind !== 'metadata' && b.kind !== 'reference')
      .map(b => print ? printExportOptions.blockHTML(b) : b.html).join('\n');
    // Remove both the editor placeholder and its private comment text.
    article.querySelectorAll('.markdown-comment').forEach(el=>el.remove());
    if(syntax.preserveSpaces)projectSpaces(article,true);
    projectFootnotes(article);
    media?.project(article);
    media?.finish();
    projectHeadingAnchors(article);
    projectDiagrams(article);
    if (print) {
      printExportOptions.breaks(article);
      printDocumentFields.snapshot(article);
      sectionNumbers.project(article);
    }
    return article;
  }

  function serialize(article, name, styled, options) {
    const doc = document.implementation.createHTMLDocument();
    // Copy the trusted, self-contained stylesheet, including its font notice,
    // only if the document actually contains rendered MathML.
    const mathStyle = styled && article.querySelector('math') ? $('#math-typesetting').textContent : '';
    doc.documentElement.lang = 'zh-CN';
    doc.head.innerHTML = '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">';
    const csp = doc.createElement('meta');
    csp.httpEquiv = 'Content-Security-Policy';
    csp.content = "default-src 'none'; img-src data:; base-uri 'none'; form-action 'none'" +
      (article.querySelector('#rm-included-media')?'; media-src data:':'') +
      (styled ? "; style-src 'unsafe-inline'" : '') + (mathStyle ? '; font-src data:' : '');
    doc.head.append(csp);
    htmlExportOptions.apply(doc,article,name,styled,options);
    if (styled) {
      const css = doc.createElement('style');
      css.textContent = style + (article.querySelector('#rm-included-media')?'audio,video{max-width:100%;max-height:85vh}':'') + '\n' + options.css + '\n' + mathStyle;
      doc.head.append(css);
    } else htmlExportOptions.unstyle(article);
    projectMathLinks(article);
    doc.body.append(article);
    return '<!doctype html>\n' + doc.documentElement.outerHTML;
  }

  function save(html, name) {
    if (desktop) return send('exportHtml',{html});
    const url = URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'}));
    const link = document.createElement('a');
    link.download = name + '.html';
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  function clearPrint() {
    printDocumentFields.clear();
    $('#print-document')?.remove();
    $('#print-layout')?.remove();
    document.body.classList.remove('print-ready');
  }

  function preparePrint(article) {
    clearPrint();
    article.id = 'print-document';
    printDocumentFields.activate(article);
    printExportOptions.layout(article);
    fitPrintedEquations(article);
    document.body.append(article);
    document.body.classList.add('print-ready');
  }

  // Browser menu printing has a synchronous beforeprint event. For the
  // toolbar and shortcut, finish decoding images before requesting the dialog.
  window.addEventListener('beforeprint', () => {
    if (state.large || $('#print-document')) return;
    const article = snapshot(true);
    hooks.mount.forEach(fn => fn(article, {kind:'export',html:''}));
    preparePrint(article);
  });
  window.addEventListener('afterprint', clearPrint);
  resetHooks.push(clearPrint);
  hooks.changes.push(() => {
    if (document.body.classList.contains('print-ready')) clearPrint();
  });

  let previous,busy=false;
  const label=desktop?'导入与导出':'导出文档';
  const trigger = button('#files','导出',label+' (⌘⇧E 或 Ctrl+Shift+E)',toggle,'export');
  if (desktop) {
    const prefix=document.createElement('span');
    prefix.textContent='导入 /';
    trigger.prepend(prefix);
    trigger.setAttribute('aria-label',label);
  }
  queueMicrotask(() => $('#files').append(trigger));
  const panel = document.createElement('div');
  panel.id = 'export-panel';
  macSurface.bindExport?.(panel);
  panel.setAttribute('role','dialog');
  panel.setAttribute('aria-label',label);
  trigger.setAttribute('aria-expanded','false');
  trigger.setAttribute('aria-haspopup','dialog');

  function close(restore = false) {
    if (!panel.isConnected) return;
    panel.remove();
    trigger.setAttribute('aria-expanded','false');
    if (restore) (previous?.isConnected ? previous : trigger).focus({preventScroll:true});
  }

  async function run(id,settings,media) {
    if (trigger.disabled || pageBusy || streamInput.hold()) return;
    close(true);
    const original = fileInfo;
    const name = state.name.replace(/\.[^.]+$/, '') || '未命名';
    if (id==='export-image' && !settings) return;
    if (state.large) {
      if(id==='export-plain')return streamExport.start('html',name,null);
      if(id==='export-image'){
        const output=settings.chapter?name+'-标题'+settings.ordinal:name;
        return streamPrint((article,current)=>
          documentImageExport.save(article,style,settings,output,current),settings.chapter,true);
      }
      if(id==='print'||id==='print-chapter')return streamPrint(article=>{
        preparePrint(article);
        try{if(desktop)send('print');else window.print()}
        catch(error){clearPrint();throw error}
      },settings?.chapter);
      const indexed=id==='export-stream-outline',embed=id==='export-stream-images'||!!settings?.embed;
      return streamExport.start(indexed||embed||id==='export-stream-html'||media?'html':'text',name,style,embed,indexed,media);
    }
    trigger.disabled = busy = true;
    try {
      if(id==='export-text')return await streamExport.plain(name);
      const options=id==='print'||settings?null:htmlExportOptions.capture(id==='export-html');
      const article = snapshot(id==='print',media);
      if(id==='export-image')sectionNumbers.project(article);
      await includeImages(article);
      if ((id === 'print'||settings) && article.querySelector('math') && document.fonts) {
        // A document may still be in source mode. Wait for the first font
        // decode before the host takes a snapshot for the print dialog.
        await document.fonts.load('18px "Latin Modern Math"').catch(() => []);
      }
      if (fileInfo !== original) return;
      if (id==='export-image') {
        await documentImageExport.save(article,style,settings,name,
          ()=>fileInfo===original && !switching && !pageBusy && pendingSave===null);
        return;
      }
      if (id === 'print') {
        preparePrint(article);
        if (desktop) send('print');
        else window.print();
        return;
      }
      const content=serialize(article,name,id === 'export-html',options);
      if(media&&desktop&&new Blob([content]).size>32*1024*1024)
        throw Error('网页合计超过 32 MiB，请减少图片或单独分享音视频');
      save(content,name);
    } catch (err) {
      notify('无法导出 · ' + err.message);
    } finally {
      busy = false;trigger.disabled = pageBusy;
    }
  }

  function option(id,label,large=false,configure) {
    const item = document.createElement('button');
    item.type = 'button';
    item.id = id;
    item.dataset.large=String(large);
    item.textContent = label;
    // AppKit can click an option on the detached panel. A settings
    // dialog must not take focus from input awaiting its source pages.
    item.onclick = configure ? () => {
      if(streamInput.hold())return;
      close(true);configure();
    } : () => run(id);
    panel.append(item);
  }
  option('export-html','HTML（带样式）');
  option('export-media','HTML（含当前音视频）…','all',()=>chooseExportMedia(media=>run('export-html',undefined,media)));
  option('export-text','纯文本 (.txt)','all');
  const textItem=panel.lastChild;
  textItem.title='去除 Markdown 格式后导出 UTF-8 文本。代码与 HTML 片段可能保留源码，请检查后再分享';
  option('export-stream-html','HTML（分块渲染）',true);
  panel.lastChild.title='图片显示替代文字，超长块保留源码。支持跨区段的公式编号与引用，标题链接请用“大纲和目录”或“无样式”';
  option('export-plain','HTML（无样式）','all');
  option('export-stream-images','HTML（嵌入可预览图片）',true);
  panel.lastChild.title='嵌入本地、内嵌及已确认加载的网络图片，最多 256 处，编码后合计 32 MiB。导出不联网，超长块保留源码';
  option('export-stream-outline','HTML（大纲和目录）…',true,
    ()=>editStreamOutline(settings=>run('export-stream-outline',settings)));
  const runImage=settings=>run('export-image',settings);
  option('export-image','图片 (PNG / JPEG)…','all',()=>documentImageExport.edit(runImage));
  option('export-presets','选择或新建导出预设…','all',()=>chooseExportPreset(runImage,run));
  if (desktop) option('export-document','更多格式 (Pandoc)…',false,pandocDialog.write);
  if (desktop) option('export-location','导出位置与结果…','all',exportLocation.edit);
  if(!desktop)option('web-edit-backup','备份与恢复修改区段…',true,()=>webRecovery.open());
  if(webCopy.available()){
    option('save-markdown-copy','另存并校验 Markdown 副本…','all',()=>saveFile(true));
    panel.lastChild.title='另存到新的 .md 文件，逐字节校验。当前文稿的保存状态不变 (Ctrl+Shift+S)';
  }
  option('print','打印或另存 PDF…','all');
  panel.lastChild.title = '使用系统打印对话框 (⌘P 或 Ctrl+P)';
  option('print-chapter','按章节打印或另存 PDF…',true,
    ()=>selectPrintChapter(chapter=>run('print-chapter',{chapter})));
  option('print-options','打印与 PDF 设置…','all',()=>printExportOptions.edit(null,run));
  if(desktop)option('print-pdf-copy','生成 PDF 副本…','all',printPdf.save);
  option('html-options','HTML 导出设置…','all',()=>htmlExportOptions.edit(null,run));
  if (desktop) option('import-document','导入文稿 (Pandoc)…','all',pandocDialog.read);
  if (desktop) option('pandoc-tool','Pandoc 安装位置…','all',pandocTool.edit);

  function toggle() {
    if (trigger.disabled || pageBusy || streamInput.hold()) return;
    if (panel.isConnected) return close(true);
    previous = document.activeElement === document.body ? trigger : document.activeElement;
    // Preserve both established keyboard orders. A large document starts
    // with TXT. In ordinary files the two HTML commands stay together.
    panel.insertBefore(textItem,panel.querySelector(state.large?'#export-stream-html':'#export-image'));
    for (const item of panel.children) {
      if(item.id==='export-plain')item.title=state.large?'导出整篇文稿，保留文内目录和标题链接。图片显示替代文字，超长块保留源码':'';
      if(item.id==='print-pdf-copy'){item.hidden=!printPdf.available();continue}
      item.hidden=item.id==='export-media'?!localPlayer.loaded():item.dataset.large!=='all' && item.dataset.large!==String(state.large);
    }
    document.body.append(panel);
    trigger.setAttribute('aria-expanded','true');
    const left = Math.min(trigger.getBoundingClientRect().left, innerWidth-panel.offsetWidth-8);
    panel.style.left = Math.max(8,left) + 'px';
    panel.querySelector('button:not([hidden])').focus({preventScroll:true});
  }

  function outside(e) {
    if (!trigger.contains(e.target) && !panel.contains(e.target)) close();
  }
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('focusin', outside);
  panel.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); close(true); }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const visible=Array.from(panel.querySelectorAll('button:not([hidden])'));
      const index=visible.indexOf(e.target),n=visible.length;
      visible[(index+n+(e.key==='ArrowDown' ? 1 : -1))%n].focus();
    }
  });
  hooks.key.push((e,key,mod) => {
    if (mod && key === 'p' && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      run('print');
      return true;
    }
    if (!mod || key !== 'e' || !e.shiftKey) return false;
    e.preventDefault();
    toggle();
    return true;
  });
  hooks.status.push(() => {
    trigger.disabled=pageBusy||busy;
    if (pageBusy) close();
  });
  resetHooks.push(() => close());
});
