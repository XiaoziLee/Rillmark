// Page dimensions and all four margins use millimetres. Only known keys and
// bounded numbers reach @page, even after a corrupted preference is loaded.
const printExportOptions=(()=>{
  const storage='rillmark.print-layout';
  const paper={auto:[210,297],a3:[297,420],a4:[210,297],a5:[148,210],
    b5:[176,250],letter:[215.9,279.4],legal:[215.9,355.6]};
  const type=printTypeOptions();
  const edges=['top','right','bottom','left'];
  const defaults={paper:'auto',wide:false,width:210,height:297,top:17,right:17,bottom:17,left:17,
    reading:'editor',chapters:false,palette:'light'};
  function dimensions(value) {
    if (!value||!type.valid(value)||!['editor','sans','serif'].includes(value.reading)) return;
    if (value.palette!==undefined&&!['light','dark','reader','local'].includes(value.palette)) return;
    if (typeof value.wide!=='boolean'||typeof value.chapters!=='boolean') return;
    const number=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max&&Math.round(n*10)===n*10;
    if (!edges.every(key=>number(value[key],0,200))) return;
    if (!number(value.width,50,1200)||!number(value.height,50,1200)) return;
    let size;
    if (value.paper==='custom') size=[value.width,value.height];
    else if (typeof value.paper==='string' && Object.hasOwn(paper,value.paper)) size=paper[value.paper];
    else return;
    const [w,h]=value.wide && value.paper!=='auto'?[size[1],size[0]]:size;
    const width=w-value.left-value.right,height=h-value.top-value.bottom;
    if (width<30 || height<30) return;
    return {w,h,width:Math.round(width*10)/10,height:Math.round(height*10)/10};
  }
  let current=defaults,dialog;
  try {
    const stored=JSON.parse(localStorage.getItem(storage));
    if (dimensions(stored)) current={...defaults,...stored};
  } catch { /* Use system paper and the original 17 mm margins. */ }
  hooks.start.push(()=>resetHooks.push(()=>dialog?.close()));

  function presets(){
    return layoutPresets('pdf',defaults,
      values=>!!dimensions(values)&&(values.paper!=='auto'||!values.wide),
      {...type.extra,yaml:value=>value===true});
  }
  function edit(request,run) {
    if (pageBusy||switching||composing||document.querySelector('dialog[open]')) return;
    const store=state.large?flow.store:null;
    let source=store?'':state.text,reading=!!store;
    const box=dialog=document.createElement('dialog');
    box.id='print-settings';
    box.className='export-settings';
    box.setAttribute('aria-labelledby','print-settings-title');
    box.innerHTML='<form autocomplete="off"><h3 id="print-settings-title">打印与 PDF 设置</h3>'+
      '<div class="export-row"><label>纸张<select name="paper">'+
      '<option value="auto">系统默认</option><option value="a3">A3</option><option value="a4">A4</option>'+
      '<option value="a5">A5</option><option value="b5">B5</option><option value="letter">Letter</option>'+
      '<option value="legal">Legal</option><option value="custom">自定尺寸</option></select></label>'+
      '<label class="export-check"><input name="wide" type="checkbox">横向</label></div>'+
      '<div class="export-row print-custom"><label>纸宽 (mm)<input type="number" name="width"></label>'+
      '<label>纸高 (mm)<input type="number" name="height"></label></div>'+
      '<div class="export-row print-margins"><label>上 (mm)<input type="number" name="top"></label>'+
      '<label>右 (mm)<input type="number" name="right"></label>'+
      '<label>下 (mm)<input type="number" name="bottom"></label>'+
      '<label>左 (mm)<input type="number" name="left"></label></div>'+
      '<p role="status"></p><div class="export-row"><label>正文字体<select name="reading">'+
      '<option value="editor">跟随编辑器</option><option value="sans">无衬线</option>'+
      '<option value="serif">衬线</option></select></label>'+
      '<label>打印配色<select name="palette"><option value="light">白纸</option>'+
      '<option value="dark">深色</option><option value="reader">跟随编辑器</option>'+
      '<option value="local">编辑器与本地样式</option></select></label></div>'+
      '<p class="print-local" hidden>沿用已启用的本地 CSS 中支持的排版和颜色。保留纸张宽度与页边距，不使用本地背景图和导入字体。</p>'+
      '<p class="print-background" hidden>请在打印预览中核对背景。若背景未显示，请启用背景图形或改用白纸。</p>'+
      '<label class="export-check"><input name="chapters" type="checkbox">一级标题和文末脚注另起一页</label>'+
      '<p>独立公式和行内公式过宽时会缩小。若编号或上下标太小，请改用横向纸张，或将公式拆成多行。</p>'+
      '<p>手动分页可独立一段写入 <code>&lt;!-- pagebreak --&gt;</code>。最终页面以系统打印预览为准。</p>'+
      '<div class="export-actions"><button type="button" name="resetOptions">恢复默认</button>'+
      '<button type="button" name="cancel">取消</button><button type="submit">应用设置</button></div></form>';
    const form=box.querySelector('form');
    const fields=form.elements;
    const details=printDocumentFields.mount(form);
    const margins=printMargins.mount(form);
    const typography=type.mount(form);
    const direct=run&&directExport(form,'pdf',run);
    const status=form.querySelector('[role=status]');
    const submit=form.querySelector('[type=submit]');
    for (const input of form.querySelectorAll('input[type=number]')) {
      const dimension=!edges.includes(input.name);
      input.step='0.1';input.min=dimension?'50':'0';input.max=dimension?'1200':'200';input.required=true;
    }
    function read() {
      const values=typography.read();
      for (const key of Object.keys(defaults)) {
        const field=fields[key];
        values[key]=field.type==='checkbox'?field.checked:field.type==='number'?field.valueAsNumber:field.value;
      }
      return values;
    }
    function update() {
      const system=fields.paper.value==='auto';
      const custom=fields.paper.value==='custom';
      fields.wide.disabled=system;
      form.querySelector('.print-background').hidden=fields.palette.value==='light';
      form.querySelector('.print-local').hidden=fields.palette.value!=='local';
      if (system) fields.wide.checked=false;
      form.querySelector('.print-custom').hidden=!custom;
      for (const edge of ['width','height']) {
        if (!custom && !fields[edge].validity.valid) fields[edge].value=defaults[edge];
        fields[edge].disabled=!custom;
      }
      const values=read(),size=dimensions(values),issue=margins.validate(values,source);
      submit.disabled=reading||!size||!!issue;
      if(direct)direct.disabled=submit.disabled;
      status.classList.toggle('print-invalid',submit.disabled);
      status.textContent=reading?'正在读取文首…':!size?'请检查纸张与页边距，正文区域的宽和高至少要有 30 mm。':
        issue?issue:
        system?'页边距按上、右、下、左设置。请在系统对话框核对纸张。':
        '纸张 '+size.w+' × '+size.h+' mm，正文区域 '+size.width+' × '+size.height+' mm。';
    }
    function fill(values) {
      typography.fill(values);
      for (const key of Object.keys(defaults)) {
        const input=fields[key];
        if (input.type==='checkbox')input.checked=values[key];
        else input.value=values[key];
      }
      update();
    }
    // Only a named preset can carry the YAML switch. The global paper
    // settings and document values stay separate, even after submission.
    const load=presets().attach(form,
      ()=>fields.yaml.checked?{...read(),yaml:true}:read(),
      values=>{
        fields.yaml.checked=values.yaml===true;
        fill(values); // Validate YAML margin overrides against this document.
        if(fields.yaml.checked){
          form.querySelector('#print-fields').open=true;
          return '此预设会用文首 YAML 覆盖文稿信息及页眉页脚。点击「应用设置」后仅当前文稿生效。';
        }
      });
    fields.resetOptions.onclick=()=>{details.reset();margins.reset();fill(defaults)};
    fields.cancel.onclick=()=>box.close();
    form.oninput=update;
    form.onsubmit=e=>{
      e.preventDefault();
      const values=read();
      if (!box.open||box!==dialog||reading||store&&store!==flow.store||!dimensions(values)||margins.validate(values,source)) return;
      current=values;
      details.apply();
      margins.apply();
      try {localStorage.setItem(storage,JSON.stringify(values));}catch{}
      box.close();
    };
    box.onclose=()=>{box.remove();if(dialog===box)dialog=null;};
    document.body.append(box);
    fill(current);box.showModal();load(request);
    if(store){
      const valid=()=>box.open&&box===dialog&&store===flow.store;
      htmlExportOptions.prefix(store,()=>{if(!valid())throw Error('文档已切换')}).then(text=>{
        if(!valid())return;
        source=text;reading=false;update();
      },()=>{if(valid())status.textContent='文首读取失败，请检查文件后重新打开设置。'});
    }
  }

  function layout(article) {
    const {w,h,height}=dimensions(current);
    const css=document.createElement('style');
    css.id='print-layout';
    css.media='print';
    const size=current.paper==='auto'?'auto':w+'mm '+h+'mm';
    const margin=edges.map(edge=>current[edge]+'mm').join(' ');
    css.textContent='@page{size:'+size+';margin:'+margin+'}';
    const local=current.palette==='local';
    const colors=printPalette(local?'reader':current.palette);
    css.textContent+=colors.css+printMargins.css(article,current,colors.muted);
    if(local)css.textContent+=captureLocalThemeCSS('print');
    css.textContent+=type.css(current);
    if (current.paper!=='auto') {
      css.textContent+='#print-document :is(img,svg){max-height:'+height+'mm;max-width:100%}';
    }
    if (current.chapters) css.textContent+='#print-document>h1:not(:first-child){break-before:page;margin-top:0}';
    if (current.reading!=='editor') {
      const font=current.reading==='sans'?'system-ui,sans-serif':'Georgia,"Songti SC","Noto Serif CJK SC",serif';
      css.textContent+='#print-document{font-family:'+font+'!important}';
    }
    document.head.append(css);
  }
  // Accept only stand-alone markers in the print projection. Never copy a
  // document-provided CSS declaration into a live DOM node.
  function blockHTML(block,text=state.text) {
    if (block.kind==='html') {
      const source=text.slice(block.start,block.end).trim();
      if (/^<!--\s*page-?break\s*-->$/i.test(source) ||
          /^<div\s+style\s*=\s*(["'])\s*page-break-(?:before|after)\s*:\s*always\s*;?\s*\1\s*>\s*<\/div>$/i.test(source)) {
        return '<hr class="rm-page-marker">';
      }
    }
    return block.html;
  }
  function breaks(article,printing=true) {
    if(printing&&current.tableColumns){
      const skipped=groupPrintTables(article,current.tableColumns);
      if(skipped)notify(skipped+' 个表结构复杂或首列内容过多，保留原表，请核对宽度');
    }
    let previous=false,pending=false;
    for (const el of Array.from(article.children)) {
      if (el.classList.contains('rm-page-marker')) {
        el.remove();
        pending=previous;
        continue;
      }
      if (pending) el.classList.add('rm-print-break');
      pending=false;
      previous=true;
    }
    // Only a trailing run of definitions forms the notes section. Preserve
    // in-text definitions and explicit breaks, without moving any anchors.
    if(printing&&current.chapters){
      let first=article.lastElementChild;
      if(!first?.matches('aside.footnote'))return;
      while(first.previousElementSibling?.matches('aside.footnote'))first=first.previousElementSibling;
      if(first.previousElementSibling)first.classList.add('rm-print-break');
    }
  }
  return {edit,presets,layout,dimensions,blockHTML,breaks};
})();
