let captureLocalThemeCSS=()=>'';
// Read only files explicitly chosen by the user. Store text locally and
// re-validate it on every restore. Removing a style never deletes a file.
function mountThemeLibrary(panel,closeMenu,preserveLayout) {
  const key='rillmark.localThemes',root=document.documentElement;
  const style=document.createElement('style');
  style.id='local-document-style';
  document.head.append(style);
  const trigger=document.createElement('button');
  trigger.type='button';trigger.id='local-themes';
  trigger.setAttribute('aria-haspopup','dialog');
  trigger.onclick=open;
  panel.append(trigger);

  function fileInfo(name) {
    if (typeof name!=='string'||!/^[\p{L}\p{N}][\p{L}\p{N} _.-]{0,55}\.css$/iu.test(name))
      throw Error('请使用简短的主题名称和 .css 扩展名');
    const id=name.normalize('NFC').toLowerCase();
    const kind=id==='base.user.css'?'base':id.endsWith('.user.css')?'override':'theme';
    return {name,id,kind};
  }
  function valid(raw) {
    if (!Array.isArray(raw.files)||raw.files.length>12) throw Error('最多保留 12 个样式文件');
    const seen=new Set();
    let total=0,fontBytes=0,imageBytes=0;
    const files=raw.files.map(({name,text,on,faces=[],background})=>{
      const item=fileInfo(name);
      if (seen.has(item.id)) throw Error('文件名重复，请一次选择一份同名样式');
      seen.add(item.id);
      if((fontBytes+=themeFonts.valid(faces))>themeFonts.limit)throw Error('本地主题的字体合计最多 1.5 MiB');
      if((imageBytes+=themeBackgrounds.valid(background))>themeBackgrounds.limit)
        throw Error('主题背景图处理后合计最多 512 KiB');
      localThemeRules.parse(text,themeFonts.names(faces),false,!!background);
      const size=new TextEncoder().encode(text).length;
      if (size>65536||(total+=size)>512*1024) throw Error('单个样式最多 64 KiB，合计最多 512 KiB');
      return {name,text,on:on!==false,faces,background};
    });
    const chosen=mode=>files.some(f=>fileInfo(f.name).kind==='theme'&&fileInfo(f.name).id===raw[mode])?raw[mode]:'';
    return {files,enabled:raw.enabled!==false,light:chosen('light'),dark:chosen('dark')};
  }

  let library=valid({files:[]}),dialog,notice='',sheets=[],adjusted=false;
  const activateFonts=themeFonts.registry(preserveLayout,()=>notify('本地字体不可用，已使用备用字体'));
  const activateBackground=themeBackgrounds.registry();
  // Recompile from the same validated layers. Never copy a live <style>
  // node, filenames, comments, or the raw source of a local file.
  captureLocalThemeCSS=target=>localThemeRules.compile(sheets,target==='print'?'print':'article').css;
  try {
    const stored=localStorage.getItem(key);
    if (stored) {
      if (stored.length>4200000) throw Error('过大');
      library=valid(JSON.parse(stored));
    }
  } catch {notice='本地偏好不可用或样式无效，已使用内置样式。';}
  function project() {
    const {palette,theme}=root.dataset;
    const files=new Map(library.files.filter(f=>f.on).map(f=>[fileInfo(f.name).id,f]));
    const selected=files.get(library[palette]);
    const stem=selected?library[palette].slice(0,-4):theme;
    sheets=library.enabled?[selected,files.get('base.user.css'),files.get(stem+'.user.css')].filter(Boolean):[];
    activateFonts(sheets);
    const result=localThemeRules.compile(sheets);
    activateBackground(result.background);
    adjusted=result.adjusted;
    if (style.textContent!==result.css||JSON.stringify(sectionNumbers.format())!==JSON.stringify(result.numbering))
      preserveLayout(()=>{style.textContent=result.css;sectionNumbers.configure(result.numbering)});
    trigger.textContent='本地主题样式…';
    trigger.dataset.active=String(sheets.length>0);
    if (dialog?.open) render(dialog);
  }
  function save(next,message='') {
    library=valid(next);
    notice=message;
    try {localStorage.setItem(key,JSON.stringify(library));}
    catch {notice='无法写入本地偏好，本次会话内有效。';}
    project();
  }
  function render(box) {
    const {palette,theme}=root.dataset;
    box.querySelector('#local-enabled').checked=library.enabled;
    for (const mode of ['light','dark']) {
      const field=box.querySelector('#local-'+mode);
      field.replaceChildren(new Option('使用内置主题',''));
      for (const file of library.files) {
        const {id,kind}=fileInfo(file.name);
        if (kind==='theme') field.add(new Option(file.name+(file.on?'':'（停用）'),id));
      }
      field.value=library[mode];
      field.disabled=!library.enabled;
      field.onchange=()=>save({...library,[mode]:field.value});
    }
    box.querySelector('#local-summary').textContent=(palette==='dark'?'深色':'浅色')+
      ' · 内置 '+theme+sheets.map(f=>' → '+f.name).join('');
    const list=box.querySelector('#local-list');
    list.replaceChildren();
    for(const file of library.files) {
      const row=document.createElement('div');
      const label=document.createElement('label');
      const checkbox=document.createElement('input');
      checkbox.type='checkbox';checkbox.checked=file.on;
      checkbox.onchange=()=>save({...library,files:library.files.map(f=>f===file?{...f,on:checkbox.checked}:f)});
      const title=document.createElement('span');
      title.textContent=file.name+(file.faces.length?' · '+file.faces.length+' 个字体':'')+(file.background?' · 背景图':'');
      label.append(checkbox,title);
      const remove=document.createElement('button');
      remove.type='button';remove.textContent='移除';
      remove.setAttribute('aria-label','移除 '+file.name);
      remove.onclick=()=>save({...library,files:library.files.filter(f=>f!==file)},'已从列表移除，磁盘原件保留。');
      row.append(label,remove);list.append(row);
    }
    box.querySelector('[role=status]').textContent=notice+(adjusted?' 已调整对比度过低的文字颜色。':'');
  }
  async function install(box,files) {
    const styles=files.filter(f=>/\.css$/i.test(f.name));
    if(!styles.length||styles.length>12||files.length>256)throw Error('请选择 1 至 12 个 CSS 文件和配套资源，目录最多 256 项');
    const incoming=[];
    let total=0,imageBytes=0;
    for(const file of styles) {
      fileInfo(file.name);
      if (file.size>65536) throw Error('单个样式文件最大 64 KiB');
      const raw=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
      const {text:fontless,faces}=await themeFonts.parse(raw,file,files);
      if(!box.open||box!==dialog)return;
      const {text,background}=await themeBackgrounds.parse(fontless,file,files);
      if(!box.open||box!==dialog)return;
      if((total+=themeFonts.valid(faces))>themeFonts.limit)throw Error('本地主题的字体合计最多 1.5 MiB');
      if((imageBytes+=themeBackgrounds.valid(background))>themeBackgrounds.limit)
        throw Error('主题背景图处理后合计最多 512 KiB');
      incoming.push({name:file.name,text,on:true,faces,background});
    }
    if (!box.open||box!==dialog) return;
    const ids=incoming.map(f=>fileInfo(f.name).id);
    const kept=library.files.filter(f=>!ids.includes(fileInfo(f.name).id));
    const next={...library,enabled:true,files:kept.concat(incoming)};
    const theme=incoming.map(f=>fileInfo(f.name)).find(f=>f.kind==='theme');
    if (theme) next[root.dataset.palette]=theme.id;
    save(next,'已载入 '+incoming.length+' 个本地样式。');
  }
  function open() {
    if (dialog||pageBusy||switching||document.querySelector('dialog[open]')) return;
    const field=active?.field;
    const selection=field&&[field.selectionStart,field.selectionEnd,field.selectionDirection];
    closeMenu();
    const box=dialog=document.createElement('dialog');
    box.id='theme-library';box.className='export-settings';
    box.setAttribute('aria-labelledby','theme-library-title');
    box.innerHTML='<h3 id="theme-library-title">本地主题样式</h3>'+
      '<div class="export-section"><label class="export-check"><input id="local-enabled" type="checkbox">启用本地样式</label>'+
      '<button type="button" id="local-add">选择 CSS、字体与图片…</button><input id="local-input" type="file" accept=".css,.woff,.woff2,.ttf,.otf,.png,.jpg,.jpeg,.webp" multiple hidden></div>'+
      '<div><button type="button" id="local-folder">选择主题文件夹…</button><input id="local-directory" type="file" webkitdirectory multiple hidden></div>'+
      '<div class="export-row"><label>浅色主题<select id="local-light"></select></label>'+
      '<label>深色主题<select id="local-dark"></select></label></div>'+
      '<p id="local-summary"></p><div id="local-list"></div><p role="status"></p>'+
      '<details><summary>样式顺序和可用规则</summary>'+
      '<p>预览按内置样式、主题、base.user.css、主题名.user.css 的顺序应用。可同时选择多份文件，同名替换。停用或移除只影响本机设置。</p>'+
      '<p>例如 <code>#write h1 { color: #385590; }</code>。可使用 #write、正文段落 p、标题 h1 到 h6、引用、列表、pre、pre code、table、th、td。</p>'+
      '<p>支持十六进制颜色、底色、边框色、常用系统字体、字号、字重、字距、行距、段距、对齐和 480–1200 px 版心。文件需为 UTF-8，单个不超过 64 KiB。</p>'+
      '<p>将背景图与 CSS 一起选择，例如 <code>#write { background-image: url("纸纹.png"); background-size: cover; }</code>。子目录请选主题文件夹。用 <code>background-image: none</code> 取消前一层的背景。</p>'+
      '<p>每个样式可引用一张静态 PNG、JPEG 或 WebP，原图最大 8 MiB。仅本机保存缩小的预览副本，合计最多 512 KiB。文稿区域自动淡化背景，打印和导出不带背景图。</p>'+
      '<p>本地字体可与 CSS 一起选择。包含子目录时请选择整个主题文件夹。例如 <code>@font-face { font-family: Book; src: url("fonts/Book.woff2"); } p { font-family: Book, serif; }</code>。每个主题最多 8 个字形，全部主题的字体合计上限 1.5 MiB。字体只在本机预览，导出使用备用字体。不会下载外部资源。</p>'+
      '<p>启用标题编号后，可在 <code>#write</code> 中设置 <code>--heading-number-style: upper-roman</code>，或使用 decimal、decimal-leading-zero、lower-roman、upper-alpha 和 lower-alpha。用 <code>--heading-number-prefix: "第"</code> 和 <code>--heading-number-suffix: "章"</code> 添加前后文字。</p>'+
      '<p>专注模式下，可用 <code>#write { --focus-opacity: 0.6; }</code> 调整其他段落的不透明度。范围为 0.15 到 1。也支持 <code>.on-focus-mode #write &gt; *:not(.md-focus) { opacity: 0.6; }</code>。这项设置不会带入导出。</p>'+
      '<p>默认仅影响文稿预览。带样式 HTML 选“跟随编辑器”后可单独开启嵌入本地排版样式。编辑框、源码和打印保留各自的排版。</p></details>'+
      '<div class="export-actions"><button type="button" id="local-close">完成</button></div>';
    const input=box.querySelector('#local-input'),add=box.querySelector('#local-add');
    add.onclick=()=>input.click();
    const directory=box.querySelector('#local-directory'),folder=box.querySelector('#local-folder');
    folder.hidden=!("webkitdirectory" in directory);
    folder.onclick=()=>directory.click();
    input.onchange=directory.onchange=async e=>{
      const files=Array.from(e.target.files);e.target.value='';
      if (!files.length||add.disabled) return;
      add.disabled=folder.disabled=true;
      try {await install(box,files);}
      catch(error) {if (box.open) box.querySelector('[role=status]').textContent='未更改样式 · '+error.message;}
      finally {add.disabled=folder.disabled=false;}
    };
    box.querySelector('#local-enabled').onchange=e=>save({...library,enabled:e.target.checked});
    function finish() {
      box.close();
      if (field?.isConnected&&field===active?.field) {
        field.focus({preventScroll:true});
        field.setSelectionRange(...selection);
      }
    }
    box.querySelector('#local-close').onclick=finish;
    box.oncancel=e=>{e.preventDefault();finish();};
    box.onclose=()=>{box.remove();if (dialog===box) dialog=null;};
    render(box);document.body.append(box);box.showModal();
  }
  resetHooks.push(()=>dialog?.close());
  root.addEventListener('reader-theme-change',project);
  project();
}
