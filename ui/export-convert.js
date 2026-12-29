// Only the native host can select files and launch a predefined Pandoc writer.
// This page never receives absolute paths, executable names or process flags.
const pandocDialog=(()=>{
  let dialog;
  hooks.start.push(()=>resetHooks.push(()=>dialog?.close()));
  function ready() {
    if (!desktop||pageBusy||switching||composing||document.querySelector('dialog[open]')) return;
    dialog?.remove(); // The close event may still be queued after Escape.
    if (pendingSave!==null) return notify('请等待当前文稿保存完成');
    return true;
  }
  function show(box,submit,keepOpen=false) {
    const form=box.querySelector('form');
    form.querySelector('.export-actions button[type=button]').onclick=()=>box.close();
    form.onsubmit=e=>{
      e.preventDefault();
      if (!box.open||dialog!==box||pageBusy||switching||pendingSave!==null) return;
      if (!keepOpen) box.close();
      submit();
    };
    box.onclose=()=>{box.remove();if(dialog===box) dialog=null;};
    document.body.append(box);
    box.showModal();
  }
  function read(file=null) {
    if (!ready()) return;
    const box=dialog=document.createElement('dialog');
    box.id='import-settings';
    box.className='export-settings';
    box.setAttribute('aria-labelledby','import-heading');
    box.innerHTML='<form><h3 id="import-heading">导入为 Markdown 副本</h3>'+
      '<p>可选择 Word (.docx)、ODT、RTF、ePub、TeX、RST、Org、MediaWiki、DokuWiki、Textile 或 OPML 文稿。</p>'+
      '<p>使用本机安装的 Pandoc 离线转换。原文件会保留，导入后请用新文件名保存。源文件最大 16 MiB，转换后最多 2 MiB。</p>'+
      '<p>图片只保留说明，不导入文档配置和原始 HTML。排版、公式或表格可能变化，请核对结果。</p>'+
      '<div class="export-actions"><button type="button">取消</button><button type="submit">选择文稿…</button></div></form>';
    if (file) {
      const start=prepareDocumentDrop(box,file);
      show(box,start,true);
    } else show(box,()=>switchDocument('importDocument'));
  }
  const formats=[
    ['文档与演示',[
      ['docx','Word (.docx)'],['odt','OpenDocument (.odt)'],['rtf','富文本 (.rtf)'],
      ['epub','电子书 (.epub)'],['pptx','PowerPoint (.pptx)'],
      ['revealjs','Reveal.js 离线演示 (.html)']
    ]],
    ['标记与大纲',[
      ['latex','LaTeX (.tex)'],['rst','reStructuredText (.rst)'],['org','Org (.org)'],
      ['mediawiki','MediaWiki (.wiki)'],['dokuwiki','DokuWiki (.dokuwiki)'],
      ['textile','Textile (.textile)'],['opml','OPML (.opml)']
    ]],
    ['文本与 Markdown',[
      ['plain','纯文本 (.txt)'],['gfm','GitHub Markdown (.md)'],
      ['commonmark','CommonMark (.md)'],['markdown','Pandoc Markdown (.md)']
    ]]
  ];
  const presets=()=>exportPresetBook('pandoc',pandocRules(formats).valid);
  function write(request) {
    if (state.large||!ready()) return;
    if (!state.text.trim()||new TextEncoder().encode(state.text).length>LIMIT)
      return notify('请选择非空的普通文稿，最大 2 MiB');
    const box=dialog=document.createElement('dialog');
    box.id='convert-settings';
    box.className='export-settings';
    box.setAttribute('aria-labelledby','convert-heading');
    box.innerHTML='<form><h3 id="convert-heading">导出为其他格式</h3>'+
      '<label>文件类型<select name="format" required></select></label>'+
      '<div class="convert-options"></div>'+
      '<label class="export-check" hidden><input type="checkbox" name="convertDiagrams" checked>将支持的图表嵌入为 PNG，其他图表保留源码</label>'+
      '<p>使用本机 Pandoc 离线转换当前 Markdown，包含未保存的编辑。请选择新文件名，导出结果最大 32 MiB。</p>'+
      '<p>Word 和 EPUB 支持内嵌的静态 RGB 或 RGBA PNG 插图。其他图片和本地链接只保留说明。文档配置不会自动套用，原始 HTML 不参与转换，公式与排版可能变化。</p>'+
      '<div class="export-actions"><button type="button">取消</button><button type="submit">选择保存位置…</button></div></form>';
    const select=box.querySelector('select');
    for (const [title,items] of formats) {
      const group=document.createElement('optgroup');
      group.label=title;
      for (const [id,label] of items) group.append(new Option(label,id));
      select.append(group);
    }
    const form=box.querySelector('form');
    const options=pandocOptions(form,pandocRules(formats));
    const save=pandocFigures(form);
    const load=presets().attach(form,options.read,options.restore);
    show(box,()=>{
      const format=select.value;
      if (!state.large&&formats.some(([,items])=>items.some(([key])=>key===format))) {
        const settings=options.submission();
        if(settings)save(settings,options.readCover());
      }
    },true);
    load(request);
  }
  function chooseFormat(id){
    if(!formats.some(([,entries])=>entries.some(([key])=>key===id)))return;
    if(state.large)return notify('大文稿可直接导出 HTML、图片、纯文本或打印为 PDF');
    if(!ready())return;
    write();
    const select=dialog?.open&&dialog.querySelector('select[name="format"]');
    if(select){
      select.value=id;
      select.dispatchEvent(new Event('change',{bubbles:true}));
    }
  }
  return {read,write,presets,chooseFormat};
})();
