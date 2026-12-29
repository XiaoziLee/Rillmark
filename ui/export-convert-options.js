function pandocRules(formats){
  const office=['docx','odt','pptx'],indexed=['docx','odt','rtf','latex','epub'];
  const dialects=['markdown','gfm','commonmark'];
  function valid(id,settings) {
    const record=(obj,keys)=>!!obj&&typeof obj==='object'&&!Array.isArray(obj)&&
      Object.keys(obj).every(k=>keys.includes(k));
    const between=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
    if (!formats.some(([,items])=>items.some(([key])=>key===id))||
        !record(settings,['reference','tocDepth','markdown','latex'])) return false;
    if ('reference' in settings&&(!office.includes(id)||settings.reference!==true)) return false;
    if ('tocDepth' in settings&&(!indexed.includes(id)||!between(settings.tocDepth,1,6))) return false;
    if ('latex' in settings) {
      const tex=settings.latex;
      if(id!=='latex'||!record(tex,['class','paper','fontSize','numberSections'])||
         !['article','report','book','ctexart','ctexrep','ctexbook'].includes(tex.class)||!['default','a4','a5','letter','legal'].includes(tex.paper)||
         !between(tex.fontSize,10,12)||typeof tex.numberSections!=='boolean')return false;
    }
    if (!('markdown' in settings)) return true;
    const md=settings.markdown;
    return dialects.includes(id)&&record(md,['wrap','columns','tabStop','eol','ascii'])&&
      ['none','preserve','auto'].includes(md.wrap)&&between(md.columns,20,240)&&
      between(md.tabStop,1,8)&&['native','lf','crlf'].includes(md.eol)&&typeof md.ascii==='boolean';
  }
  return {office,indexed,dialects,valid};
}

function pandocOptions(form,{office,indexed,dialects,valid}) {
  const slot=form.querySelector('.convert-options');
  slot.innerHTML=`<div class="convert-style">
    <label class="export-check"><input type="checkbox" name="reference">使用参考样式文稿</label>
    <p></p>
  </div>
  <div class="export-row convert-toc">
    <label class="export-check"><input type="checkbox" name="toc">生成目录</label>
    <label>标题层级<input name="tocDepth" type="number" min="1" max="6" value="3" required></label>
  </div>
  <fieldset class="convert-latex">
    <legend>LaTeX 文档</legend>
    <label>文档类<select name="texClass">
      <option value="article">文章 · article</option><option value="report">报告 · report</option>
      <option value="book">书籍 · book</option>
      <option value="ctexart">中文文章 · ctexart</option>
      <option value="ctexrep">中文报告 · ctexrep</option>
      <option value="ctexbook">中文书籍 · ctexbook</option></select></label>
    <div class="export-row">
      <label>纸张<select name="texPaper"><option value="default">默认</option>
        <option value="a4">A4</option><option value="a5">A5</option>
        <option value="letter">Letter</option><option value="legal">Legal</option></select></label>
      <label>正文字号<select name="texSize"><option value="10">10 pt</option>
        <option value="11">11 pt</option><option value="12">12 pt</option></select></label>
    </div>
    <label class="export-check"><input type="checkbox" name="texNumber">章节自动编号</label>
    <p></p>
  </fieldset>
  <p class="convert-reveal" hidden>单个 HTML 文件，内含 Reveal.js 播放器。用标题或空行间的 --- 分页，打开后按空格键翻页。图片和全部链接只保留说明。</p>
  <fieldset class="convert-md">
    <fieldset><legend>段内换行</legend>
      <label><input type="radio" name="wrap" value="none" checked>合并</label>
      <label><input type="radio" name="wrap" value="preserve">保留</label>
      <label><input type="radio" name="wrap" value="auto">自动</label>
    </fieldset>
    <div class="export-row">
      <label>换行宽度（列）<input type="number" name="columns" min="20" max="240" value="72" required></label>
      <label>缩进宽度（列）<input type="number" name="tabStop" min="1" max="8" value="4" required></label>
    </div>
    <fieldset><legend>行尾</legend>
      <label><input type="radio" name="eol" value="native" checked>跟随系统</label>
      <label><input type="radio" name="eol" value="lf">LF</label>
      <label><input type="radio" name="eol" value="crlf">CRLF</label>
    </fieldset>
    <label class="export-check"><input type="checkbox" name="ascii">尽量转为 ASCII 字符实体</label>
    <p>缩进和转义效果取决于方言。导出会重新排版，保留原始文本请使用“另存为”。</p>
  </fieldset>`;
  const {format,reference,toc,tocDepth,wrap,columns,tabStop,eol,ascii}=form.elements;
  const style=slot.querySelector('.convert-style'),note=style.querySelector('p');
  const contents=slot.querySelector('.convert-toc');
  const markdown=slot.querySelector('.convert-md');
  const latex=slot.querySelector('.convert-latex');
  const {texClass,texPaper,texSize,texNumber}=form.elements;
  const slides=slot.querySelector('.convert-reveal');
  // Selecting or removing a cover must not clear a failed/pending CSS
  // read, or vice versa. Presets keep neither file nor publication data.
  const waiting=new Set();
  const submit=form.querySelector('.export-actions [type=submit]');
  const block=key=>value=>{
    if(value)waiting.add(key);else waiting.delete(key);
    submit.disabled=waiting.size>0;
  };
  const cover=pandocCover(form,block('cover'));
  const sheet=epubStyle(form,block('css'));
  const book=epubFields(form);
  function update() {
    cover.update();book.update();sheet.update();
    style.hidden=reference.disabled=!office.includes(format.value);
    contents.hidden=toc.disabled=!indexed.includes(format.value);
    tocDepth.disabled=toc.disabled||!toc.checked;
    note.hidden=!reference.checked;
    note.textContent=`先选可信的 .${format.value} 文件（最大 16 MiB），再选保存位置。母版或页眉、页脚等内容可能一并沿用。`;
    markdown.hidden=markdown.disabled=!dialects.includes(format.value);
    columns.disabled=wrap.value!=='auto';
    latex.hidden=latex.disabled=format.value!=='latex';
    if(!latex.hidden)latex.querySelector('p').textContent=
      (['article','ctexart'].includes(texClass.value)?'一级标题作为节。':'一级标题作为章。')+
      (texClass.value.startsWith('ctex')?'导出 .tex 源文件。建议用 XeLaTeX 编译，需要 ctex 宏包和 Fandol 字体。':
        '导出 .tex 源文件。如需中文排版，可选择中文文档类。');
    slides.hidden=format.value!=='revealjs';
    slot.hidden=style.hidden&&contents.hidden&&markdown.hidden&&slides.hidden;
  }
  function restore(id,settings) {
    if (!valid(id,settings)) return;
    cover.clear();book.clear();sheet.clear();
    format.value=id;
    reference.checked=!!settings.reference;
    toc.checked=!!settings.tocDepth;
    tocDepth.value=settings.tocDepth??3;
    const md=settings.markdown;
    texClass.value=settings.latex?.class??'article';
    texPaper.value=settings.latex?.paper??'default';
    texSize.value=settings.latex?.fontSize??10;
    texNumber.checked=settings.latex?.numberSections??false;
    wrap.value=md?.wrap??'none';
    columns.value=md?.columns??72;
    tabStop.value=md?.tabStop??4;
    eol.value=md?.eol??'native';
    ascii.checked=md?.ascii??false;
    // Other controls, e.g. the diagram option, depend on the selected format.
    format.dispatchEvent(new Event('change',{bubbles:true}));
  }
  function read() {
    const settings={};
    if (!reference.disabled&&reference.checked) settings.reference=true;
    if (!tocDepth.disabled) settings.tocDepth=tocDepth.valueAsNumber;
    if (!latex.disabled&&(texClass.value!=='article'||texPaper.value!=='default'||texSize.value!=='10'||texNumber.checked)){
      settings.latex={class:texClass.value,paper:texPaper.value,fontSize:Number(texSize.value),numberSections:texNumber.checked};
    }
    if (!markdown.disabled) {
      const md={wrap:wrap.value,columns:columns.disabled?72:columns.valueAsNumber,
        tabStop:tabStop.valueAsNumber,eol:eol.value,ascii:ascii.checked};
      if (md.wrap!=='none'||md.tabStop!==4||md.eol!=='native'||md.ascii) settings.markdown=md;
    }
    return settings;
  }
  form.addEventListener('change',update);
  update();
  function submission(){
    if(waiting.size)return;
    return sheet.include(book.include(read()));
  }
  return {read,restore,submission,readCover:cover.read};
}
