// These are explicit authoring choices. Merely opening another person's
// document must never overwrite the last language selected by the writer.
const codePreferences=(()=>{
  const languages=[
    ['','纯文本'],['rust','Rust'],['javascript','JavaScript'],['typescript','TypeScript'],
    ['python','Python'],['go','Go'],['swift','Swift'],['java','Java'],['kotlin','Kotlin'],
    ['c','C'],['cpp','C++'],['csharp','C#'],['shell','Shell'],['sql','SQL'],['json','JSON'],
    ['yaml','YAML'],['html','HTML'],['xml','XML'],['css','CSS'],['jsx','JSX'],['tsx','TSX'],
    ['bash','Bash'],['zsh','Zsh'],['svg','SVG'],['sqlite','SQLite'],['postgresql','PostgreSQL'],
    ['mermaid','Mermaid'],['flow','Flowchart'],['sequence','Sequence']
  ];
  const mac=!!window.ipc?.postMessage&&window.__rillMac===true;
  const settings={language:'',apply:'both',last:'',width:mac?null:4,wrap:'auto',shiftTab:'outdent'};
  function widthFor(language){
    const script=/^(?:[mc]?js|[jt]sx?|javascript|typescript)$/i.test(language);
    return String(settings.width??(script?2:4));
  }
  function tabSize(node,language){
    const width=widthFor(language);
    if(settings.width==null&&width!=='4')node.style.setProperty('--code-tab',width);
    else node.style.removeProperty('--code-tab');
  }
  const key='rillmark.fence';
  const valid=s=>typeof s==='string'&&/^[\p{L}\p{N}_+#./-]{1,32}$/u.test(s)&&s.toLowerCase()!=='math';
  try{
    const saved=JSON.parse(localStorage.getItem(key));
    if(saved?.language==='@last'||valid(saved?.language))settings.language=saved.language;
    if(['both','typing','menu'].includes(saved?.apply))settings.apply=saved.apply;
    if(valid(saved?.last))settings.last=saved.last;
    if([2,4,8].includes(saved?.width))settings.width=saved.width;
    if(['auto','wrap','scroll'].includes(saved?.wrap))settings.wrap=saved.wrap;
    if(saved?.shiftTab==='autoIndent')settings.shiftTab=saved.shiftTab;
  }catch{}
  function refresh(){
    paper.style.setProperty('--code-tab',widthFor(''));
    if(active?.field&&active.block.kind==='code')resize(active.field);
  }
  refresh();
  function persist(){
    try{localStorage.setItem(key,JSON.stringify(settings));return true}catch{return false}
  }
  function remember(value){
    if((value===''||valid(value))&&value!==settings.last){
      settings.last=value;
      persist();
    }
  }
  function language(origin){
    if(settings.apply!=='both'&&settings.apply!==origin)return '';
    return settings.language==='@last'?settings.last:settings.language;
  }
  function open(){
    if(composing||pageBusy||document.querySelector('dialog[open]'))return;
    const field=active?.field===document.activeElement?active.field:null;
    const dialog=document.createElement('dialog');
    dialog.id='code-options';
    dialog.setAttribute('aria-labelledby','code-options-title');
    dialog.innerHTML='<form><h3 id="code-options-title">代码块设置</h3>'+
      '<label>默认语言<select id="code-default"></select></label>'+
      '<label>应用范围<select id="code-scope"></select></label>'+
      '<p>手写语言优先。自动填入后按退格或撤销，可保留空白围栏。</p>'+
      '<label>缩进宽度<select id="code-width"></select></label>'+
      '<p>用于 Tab 显示、行缩进和自动续行，不转换已有空白。</p>'+
      '<label>Shift+Tab<select id="code-shift-tab"></select></label>'+
      '<p>按 ⌘ 或 Ctrl 加 [、] 减少或增加缩进。自动缩进仅适用于括号结构明确的语言。</p>'+
      '<label>长行显示<select id="code-wrap"></select></label>'+
      '<p>打印时始终折行。特长代码块同时显示行号时会使用横向滚动。</p>'+
      '<div><button type="button">取消</button><button type="submit">应用</button></div></form>';
    const form=dialog.firstElementChild;
    const [pick,scope,width,shift,wrap]=form.querySelectorAll('select');
    const last='最近使用'+(settings.last?' · '+settings.last:'');
    const choices=[['','不指定'],['@last',last],...languages.slice(1)];
    for(const item of [settings.last,settings.language]){
      if(!choices.some(([value])=>value===item))choices.push([item,item]);
    }
    for(const [value,title] of choices)pick.add(new Option(title,value));
    for(const [value,title] of [['both','所有新代码块'],['typing','手输围栏'],['menu','菜单、按钮和快捷键']])
      scope.add(new Option(title,value));
    pick.value=settings.language;
    scope.value=settings.apply;
    if(mac)width.add(new Option('自动（JS 和 TS 用 2 个空格，其余用 4 个）','auto'));
    for(const n of [2,4,8])width.add(new Option(n+' 个空格',n));
    width.value=settings.width??'auto';
    shift.add(new Option('减少缩进','outdent'));
    shift.add(new Option('自动缩进','autoIndent'));
    shift.value=settings.shiftTab;
    for(const [value,label] of [['auto','有行号时横向滚动'],['wrap','自动折行'],['scroll','横向滚动']])
      wrap.add(new Option(label,value));
    wrap.value=settings.wrap;
    pick.onchange=()=>scope.disabled=!pick.value;
    pick.onchange();
    const finish=editorDismissal(dialog,form.querySelector('button'),field);
    form.onsubmit=e=>{
      e.preventDefault();
      settings.language=pick.value;
      settings.apply=scope.value;
      settings.width=width.value==='auto'?null:Number(width.value);
      settings.shiftTab=shift.value;
      settings.wrap=wrap.value;
      refresh();
      codePreferences.changed();
      if(!persist())notify('设置仅在本次使用期间有效');
      finish();
    };
    document.body.append(dialog);
    dialog.showModal();
  }
  return {languages,open,remember,language,
    widthFor,tabSize,get wrap(){return settings.wrap},
    get shiftTab(){return settings.shiftTab}};
})();
