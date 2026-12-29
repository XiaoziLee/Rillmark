// Export-only preferences. Text belongs to the active document and must
// never appear in the next file or the persisted visual preferences.
const htmlExportOptions=(()=>{
  const storage='rillmark.html-layout';
  const themes=['default','reader','book','night'];
  const extras=['keywords','copyright','header'];
  let layout={theme:'default',outline:false},localLayout,fields={},dialog;
  try {
    const saved=JSON.parse(localStorage.getItem(storage));
    if (themes.includes(saved?.theme)) layout={theme:saved.theme,outline:saved.outline===true,
      custom:saved.theme==='reader'&&saved.custom===true};
  } catch { /* Private WebViews may have no persistent storage. */ }
  hooks.start.push(()=>resetHooks.push(()=>{fields={};localLayout=null;dialog?.close();}));

  function frontMatter(source) {
    // Only three plain, top-level scalar keys. Do not copy arbitrary YAML,
    // process tags, expand aliases, or use the unclosed prefix of a file.
    const lines=source.slice(0,32769).split('\n');
    const values={},seen=new Set();
    if (!/^---[ \t]*$/.test(lines[0])) return values;
    for (let i=1;i<lines.length;i++) {
      const line=lines[i];
      if (/^(?:---|\.\.\.)[ \t]*$/.test(line)) {
        return i===lines.length-1&&source.length>32769?{}:values;
      }
      const m=/^(title|author|description)[ \t]*:[ \t]*(.*)$/i.exec(line);
      if (!m) continue;
      const key=m[1].toLowerCase();
      if (seen.has(key)) { delete values[key]; continue; }
      seen.add(key);
      const match=/^(?:"([^"]*)"|'([^']*)'|([^"'#]+?))(?:[ \t]+#.*)?[ \t]*$/.exec(m[2]);
      if (!match || match[3] && (/^[!&*[{>|]/.test(match[3]) || /^(?:null|~)$/i.test(match[3].trim()))) continue;
      const value=(match[1]??match[2]??match[3]).trim();
      if (value && value.length<=512) values[key]=value;
    }
    return {};
  }
  function resolve(source,manual,mode,styled=true) {
    const text={title:manual.title||'',author:manual.author||'',description:manual.description||'',footer:manual.footer||''};
    for(const key of extras)if(manual[key])text[key]=manual[key];
    if(manual.template&&htmlTemplate.applies(manual.template,styled))text.template={...manual.template};
    if (mode!=='replace' && mode!=='append') return text;
    for (const [key,value] of Object.entries(frontMatter(source))) {
      if (mode==='append' && text[key] && text[key]!==value) text[key]+=' · '+value;
      else text[key]=value;
    }
    return text;
  }
  function capture(styled) {
    const selected=localLayout||layout;
    // Fix both palette and enabled style layers before image decoding starts.
    return {layout:selected,flat:sidebarOutline.flat,numbering:sectionNumbers.mode(),numberFormat:sectionNumbers.format(),css:styled?styles(selected):'',
      fields:resolve(state.text,fields,styled?fields.styledYaml:fields.plainYaml,styled)};
  }
  // A virtual window can be anywhere in the manuscript. Follow the logical
  // prefix through deleted or shortened pieces, including unsaved changes.
  async function prefix(store,check){
    let source='';
    for(let i=0;i<store.total&&source.length<32770;i++){
      check();
      const [record]=await store.fetch(i,1);
      check();
      const raw=pageEdits.get(i)?.text??record.text;
      source+=pagePlain(raw.slice(0,65544),i).slice(0,32770-source.length);
      if(source.includes('\n')&&!/^---[ \t]*\n/.test(source))break;
      if(/\n(?:---|\.\.\.)[ \t]*\n/.test(source))break;
      if(i%16===15)await new Promise(resolve=>setTimeout(resolve,0));
    }
    return source;
  }
  async function stream(store,check,styled=true){
    const selected={...(localLayout||layout),outline:false};
    const manual={...fields},css=styled?styles(selected):'';
    const mode=styled?manual.styledYaml:manual.plainYaml;
    const source=mode==='append'||mode==='replace'?await prefix(store,check):'';
    check();
    return {css,fields:resolve(source,manual,mode,styled)};
  }
  function presets(){
    const yamlMode=value=>value==='replace'||value==='append';
    return layoutPresets('html',{theme:true,outline:true},
      values=>themes.includes(values.theme)&&typeof values.outline==='boolean',
      {styledYaml:yamlMode,plainYaml:yamlMode,template:htmlTemplate.valid});
  }
  function edit(request,run) {
    if (pageBusy||switching||composing||document.querySelector('dialog[open]')) return;
    const owner=state.large?flow.store:null;
    const box=dialog=document.createElement('dialog');
    box.id='html-settings';
    box.className='export-settings';
    box.setAttribute('aria-labelledby','html-settings-title');
    const choices='<option value="off">不使用</option><option value="replace">覆盖手填值</option>'+
      '<option value="append">追加在手填值后</option>';
    box.innerHTML='<form autocomplete="off"><h3 id="html-settings-title">HTML 导出设置</h3>'+
      '<div class="export-row"><label>样式<select name="theme">'+
      '<option value="default">简洁</option><option value="reader">跟随编辑器</option>'+
      '<option value="book">书页</option><option value="night">夜间</option></select></label>'+
      '<label class="export-check"><input name="outline" type="checkbox">显示大纲</label></div>'+
      '<label class="export-check"><input name="custom" type="checkbox">跟随编辑器时嵌入已启用的本地排版样式</label>'+
      '<label class="export-check"><input name="local" type="checkbox">样式和大纲只应用到当前文档</label>'+
      (owner?'<label class="export-check"><input name="rejectSource" type="checkbox">超长块需显示源码时，停止导出此文稿的 HTML</label>'+
        '<p>未勾选时会先询问。源码可能包含隐藏注释或本地路径。完整的代码围栏按原样显示。</p>':'')+
      '<div class="export-section"><strong>当前文档</strong><button type="button" name="read">从 YAML 读取</button></div>'+
      '<label>标题<input name="heading" placeholder="首个一级标题或文件名" maxlength="512"></label>'+
      '<label>作者<input name="author" maxlength="512"></label>'+
      '<label>摘要<input name="description" maxlength="512"></label>'+
      '<details class="html-extras"><summary>关键词、版权与页首说明</summary>'+
      '<label>网页关键词<input name="keywords" maxlength="512" placeholder="多个关键词用逗号分隔"></label>'+
      '<label>版权信息<input name="copyright" maxlength="512" placeholder="© {{author}}"></label>'+
      '<label>页首说明<input name="header" maxlength="512" placeholder="{{title}} · {{today}}"></label>'+
      '<p>关键词和版权写入网页元数据。这里和页末说明可用 {{title}}、{{author}}、{{description}}、{{today}}、{{currentFileName}}（不含扩展名）和 {{currentFileFullName}}（含扩展名）。</p></details>'+
      '<label>页末说明<input name="footer" placeholder="可使用 {{title}} 和 {{author}}" maxlength="512"></label>'+
      '<p role="status">文档信息只用于本次打开的文档，按纯文本导出。</p>'+
      '<details class="html-yaml"><summary>导出时使用文首 YAML</summary>'+
      '<div class="export-row"><label>带样式 HTML<select name="styledYaml">'+choices+'</select></label>'+
      '<label>无样式 HTML<select name="plainYaml">'+choices+'</select></label></div>'+
      '<p>仅当前文档有效。每次重新读取 title、author 和 description，缺失或空值保留手填内容。预设只记住使用方式，不保存文稿信息。</p></details>'+
      '<div class="export-actions"><button type="button" name="resetOptions">恢复默认</button>'+
      '<button type="button" name="cancel">取消</button><button type="submit">应用设置</button></div></form>';
    const form=box.querySelector('form');
    const direct=run&&directExport(form,'html',run);
    const {theme,outline,heading,author,description,footer,read,resetOptions,cancel}=form.elements;
    const {local,custom,styledYaml,plainYaml}=form.elements;
    const status=box.querySelector('[role=status]');
    if(owner){
      outline.closest('label').hidden=true;
      form.elements.rejectSource.checked=fields.rejectSource===true;
      heading.placeholder='文件名';
      status.textContent='大纲和目录在导出菜单单独选择。文档信息只应用到当前文稿。';
    }
    theme.value=(localLayout||layout).theme;
    outline.checked=(localLayout||layout).outline;
    custom.checked=(localLayout||layout).custom===true;
    theme.onchange=()=>{custom.disabled=theme.value!=='reader';};
    theme.onchange();
    local.checked=!!localLayout;
    function setYaml(values){
      styledYaml.value=values.styledYaml??'off';
      plainYaml.value=values.plainYaml??'off';
      const enabled=styledYaml.value!=='off'||plainYaml.value!=='off';
      box.querySelector('.html-yaml').open=enabled;
      return enabled;
    }
    setYaml(fields);
    const templateEditor=htmlTemplate.attach(form,fields.template);
    const load=presets().attach(form,
      ()=>{
        // Absence means off, including presets created before YAML support.
        const options={theme:theme.value,outline:outline.checked};
        for(const field of [styledYaml,plainYaml])if(field.value!=='off')options[field.name]=field.value;
        if(form.elements.saveTemplate.checked){
          const template=templateEditor.read();
          if(template===false)return null;
          if(template)options.template=template;
        }
        return options;
      },
      values=>{
        theme.value=values.theme;outline.checked=values.outline;
        // Importing user CSS always needs a separate affirmative choice.
        custom.checked=false;theme.onchange();
        templateEditor.reset(values.template,true);
        const yaml=setYaml(values);
        if(values.template)return '已载入模板原文'+(yaml?'和 YAML 选项':'')+'。应用前请核对。更新预设时取消勾选将移除已存模板。';
        if(yaml)return '此预设使用文首 YAML，请核对两种 HTML 的选项。点击「应用设置」后仅当前文稿生效。';
      });
    templateEditor.attachPresetChoice();
    heading.value=fields.title||'';
    author.value=fields.author||'';
    description.value=fields.description||'';
    footer.value=fields.footer||'';
    for(const key of extras)form.elements[key].value=fields[key]||'';
    form.querySelector('.html-extras').open=extras.some(key=>fields[key]);
    read.onclick=async()=>{
      function check(){
        if(!box.open||dialog!==box||owner&&owner!==flow.store)throw Error('文档已切换');
      }
      read.disabled=true;
      if(direct)direct.disabled=true;
      let meta;
      try{
        const text=owner?await prefix(owner,check):state.text;
        check();meta=frontMatter(text);
      }catch{
        if(box.open&&dialog===box)status.textContent='无法读取文首，请确认文件仍可访问。';
        return;
      }finally{
        read.disabled=false;
        if(direct)direct.disabled=false;
      }
      for (const [key,input] of Object.entries({title:heading,author,description})) {
        if (meta[key]) input.value=meta[key];
      }
      status.textContent=Object.keys(meta).length?'已读取文首的单行文档信息，请核对后应用。':'未找到可用的标题、作者或摘要。';
    };
    resetOptions.onclick=()=>{
      form.reset();
      templateEditor.reset();
      theme.onchange();
      status.textContent='应用后恢复默认样式并清除当前导出信息。';
    };
    cancel.onclick=()=>box.close();
    form.onsubmit=e=>{
      e.preventDefault();
      if (!box.open || box!==dialog || read.disabled || owner&&owner!==flow.store || !themes.includes(theme.value)) return;
      const template=templateEditor.read();
      if(template===false)return;
      const next={theme:theme.value,outline:owner?(localLayout||layout).outline:outline.checked,custom:theme.value==='reader'&&custom.checked};
      localLayout=local.checked?next:null;
      if (!localLayout) {
        layout=next;
        try {localStorage.setItem(storage,JSON.stringify(layout));} catch {}
      }
      fields={title:heading.value.trim(),author:author.value.trim(),
        description:description.value.trim(),footer:footer.value.trim(),
        styledYaml:styledYaml.value,plainYaml:plainYaml.value};
      for(const key of extras)fields[key]=form.elements[key].value.trim().slice(0,512);
      if(template)fields.template=template;
      if(owner)fields.rejectSource=form.elements.rejectSource.checked;
      box.close();
    };
    box.onclose=()=>{box.remove();if (dialog===box)dialog=null;};
    document.body.append(box);
    box.showModal();
    load(request);
  }
  function outline(doc,article,flat) {
    const list=doc.createElement('ol'),parents=[];
    function children(parent){
      if(!parent)return list;
      if(!parent.list){
        // Promote a leaf only when a real child follows it. Native details
        // keeps the branch keyboard-accessible in a script-free export.
        const branch=doc.createElement('details');
        const summary=doc.createElement('summary');
        branch.open=true;
        summary.append(parent.item.firstElementChild);
        parent.list=doc.createElement('ol');
        branch.append(summary,parent.list);
        parent.item.append(branch);
      }
      return parent.list;
    }
    let index=0;
    for (const el of article.children) {
      if (!/^H[1-6]$/.test(el.tagName)) continue;
      // Same ordinal as the inline [toc] and local heading links.
      el.id='rm-section-'+(++index);
      const item=doc.createElement('li');
      const a=doc.createElement('a');
      a.setAttribute('href','#'+el.id);
      a.textContent=headingCaption(el)||'无标题';
      item.append(a);
      if(flat){list.append(item);continue}
      const level=Number(el.tagName[1]);
      while(parents.length&&parents.at(-1).level>=level)parents.pop();
      children(parents.at(-1)).append(item);
      parents.push({level,item});
    }
    if (!index) return;
    const sidebar=doc.createElement('nav');
    sidebar.id='rm-outline';
    if(!flat)sidebar.className='rm-tree';
    sidebar.setAttribute('aria-label','文档大纲');
    const details=doc.createElement('details');
    details.open=true;
    const summary=doc.createElement('summary');
    summary.textContent='大纲';
    details.append(summary,list);
    sidebar.append(details);
    doc.body.className='with-outline';
    doc.body.append(sidebar);
  }
  const outlineCSS=[
    '#rm-outline{font:14px/1.55 system-ui,sans-serif;padding:24px;box-sizing:border-box;overflow-wrap:anywhere}',
    '#rm-outline summary{cursor:pointer}#rm-outline>details>summary{font-weight:600}',
    '#rm-outline ol{list-style:none;padding:0;margin:0}#rm-outline>details>ol{max-height:35vh;overflow:auto;margin-block:1em}',
    '#rm-outline a{display:block;text-decoration:none;padding:.28em 0;color:inherit}#rm-outline a:hover{text-decoration:underline}',
    '#rm-outline ol ol{padding-inline-start:1em}#rm-outline.rm-tree li>a{padding-inline-start:1.2em}',
    '#rm-outline li summary{padding:.28em 0;padding-inline-start:1.2em;text-indent:-1.2em;list-style-position:inside}',
    '#rm-outline summary a{display:inline;padding:0}',
    '@media screen and (min-width:800px){body.with-outline{display:grid;grid-template-columns:clamp(210px,22vw,290px) minmax(0,1fr)}',
    '#rm-outline{position:sticky;top:0;align-self:start;padding-block-start:3.5em;height:100vh;overflow:auto;border-inline-end:1px solid #8884}',
    '#rm-outline>details>ol{max-height:none;overflow:visible}body.with-outline article{min-width:0;width:100%;max-width:900px;box-sizing:border-box}}',
    '@media print{#rm-outline{display:none}}'
  ].join('\n');
  function styles(layout) {
    const editor=layout.theme==='reader';
    const night=layout.theme==='night';
    const reading=editor?document.documentElement.dataset.reading:layout.theme==='book'?'serif':'sans';
    const css=[];
    if (reading==='serif') css.push('body{font-family:Charter,Georgia,"Songti SC","Noto Serif CJK SC",serif}');
    if (reading==='chinese') css.push('body{font-family:"Songti SC",STSong,"Noto Serif CJK SC",serif;line-height:1.95;line-break:strict}');
    if (layout.theme==='book') css.push('@media screen{body{background:#faf6ea;color:#40392e}a{color:#81551c}pre,code,th,tbody tr:nth-child(even){background:#f1eadb}}');
    if (night) css.push('@media screen{body{color-scheme:dark;background:#202223;color:#e2e5e6}a{color:#83cfba}blockquote{color:#bec4c7}pre,code,kbd,th,tbody tr:nth-child(even){background:#2c3031}td,th,h1,h2,blockquote{border-color:#565c5e}}');
    if (layout.outline) css.push(outlineCSS);
    if (editor) css.push(themePacks.exportCSS());
    if (editor&&layout.custom) css.push(captureLocalThemeCSS());
    css.push('.rm-endnote{border-top:1px solid #8884;padding-top:1em;margin-top:3em;font-size:.9em}');
    css.push('.rm-leadnote{border-bottom:1px solid #8884;padding-bottom:1em;margin-bottom:2em;font-size:.9em}');
    return css.join('\n');
  }
  function metadata(doc,article,name,fields) {
    const heading=article.querySelector(':scope > h1');
    const stem=name.split(/[\\/]/).at(-1)||'未命名';
    const title=fields.title||(heading&&headingCaption(heading))||stem;
    doc.title=title;
    for (const key of ['author','description']) {
      if (!fields[key]) continue;
      const meta=doc.createElement('meta');
      meta.name=key;meta.content=fields[key];doc.head.append(meta);
    }
    // Keep substitutions literal and single-pass. Values from YAML or the
    // filename never become HTML, template expressions or path lookups.
    const notes={};
    if(!fields.template&&!fields.footer&&!extras.some(key=>fields[key]))return notes;
    const date=new Date();
    const variables={title,author:fields.author||'',description:fields.description||'',
      currentFileName:stem,currentFileFullName:state.name.split(/[\\/]/).at(-1)||stem,
      today:[date.getFullYear(),date.getMonth()+1,date.getDate()].map(n=>String(n).padStart(2,'0')).join('-')};
    function expand(text){
      // A title derived from a very long first heading can be much larger
      // than any of the bounded text inputs. Guard repeated substitutions.
      let units=text.length;
      return text.replace(/\{\{([a-zA-Z]+)\}\}/g,(token,key)=>{
        if(!Object.hasOwn(variables,key))return token;
        const value=variables[key];
        units+=value.length-token.length;
        if(units>65536)throw Error('网页附加内容过长，请缩短标题或减少变量');
        return value;
      });
    }
    for(const key of ['keywords','copyright']){
      if(!fields[key])continue;
      const meta=doc.createElement('meta');
      meta.name=key;meta.content=expand(fields[key]);doc.head.append(meta);
    }
    if(fields.template?.meta)htmlTemplate.head(doc,fields.template.meta,expand);
    for(const key of ['header','footer']){
      const extra=fields.template?.[key==='header'?'before':'after'];
      if(!fields[key]&&!extra)continue;
      const node=doc.createElement(key);
      node.className=key==='header'?'rm-leadnote':'rm-endnote';
      if(extra&&key==='header')htmlTemplate.append(node,extra,expand);
      if(fields[key]&&extra&&key==='header')node.append(doc.createElement('br'));
      if(fields[key])node.append(expand(fields[key]));
      if(fields[key]&&extra&&key==='footer')node.append(doc.createElement('br'));
      if(extra&&key==='footer')htmlTemplate.append(node,extra,expand);
      if(key==='header')article.prepend(node);
      else article.append(node);
      notes[key]=node.outerHTML;
    }
    return notes;
  }
  function apply(doc,article,name,styled,{fields,layout,flat,numbering,numberFormat}) {
    metadata(doc,article,name,fields);
    if (styled && layout.outline) outline(doc,article,flat);
    if (styled && layout.theme==='reader')sectionNumbers.project(article,numbering,doc.getElementById('rm-outline'),numberFormat);
  }
  function unstyle(root) {
    // Both whole documents and streamed table batches must preserve
    // Markdown alignment without relying on an inline CSS declaration.
    for(const node of root.querySelectorAll('[style]')){
      if(node.matches('th,td')&&node.style.textAlign)node.setAttribute('align',node.style.textAlign);
      node.removeAttribute('style');
    }
  }
  return {edit,presets,apply,stream,prefix,metadata,styles,frontMatter,capture,resolve,outline,outlineCSS,unstyle,
    get rejectSource(){return fields.rejectSource===true}};
})();
