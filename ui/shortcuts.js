// AltGr can present as Ctrl+Alt. The text-input key must bypass *both*
// the custom capture handler and the default editor command dispatcher.
function shortcutTextInput(event){
  return event.isComposing||event.keyCode===229||event.getModifierState?.('AltGraph')||
    ['AltGraph','Dead','Compose','Process'].includes(event.key);
}

// Use physical keys so that a different input language and Option-modified
// Mac glyphs do not change a recorded binding. Only editor commands qualify.
const shortcutEditor=(()=>{
  const key='rillmark.shortcuts.v1';
  const defaults=new Map(),names=new Map();
  for(const [id,label,combo=''] of [
    ['bold','粗体','Mod+KeyB'],['italic','斜体','Mod+KeyI'],['underline','下划线','Mod+KeyU'],
    ['link','链接','Mod+KeyK'],['strike','删除线','Mod+Shift+KeyX'],['mark','高亮','Mod+Shift+KeyH'],
    ['clear-format','清除行内格式','Mod+Backslash'],
    ['inlineMath','行内公式'],['code','行内代码'],['comment','注释'],['sup','上标'],['sub','下标'],['kbd','按键'],
    ['numbers','有序列表','Mod+Shift+Digit7'],['bullets','无序列表','Mod+Shift+Digit8'],
    ['tasks','任务列表','Mod+Shift+Digit9'],['toggleTasks','勾选任务'],['quote','引用','Mod+Shift+Period'],
    ...Array.from({length:7},(_,i)=>['h'+i,i?'标题 '+i:'正文','Mod+Digit'+i]),
    ['promote','提升标题'],['demote','降低标题'],['insert-table','插入表格'],['formula','插入公式块'],
    ['reference-link','引用链接与定义'],['footnote','插入脚注'],['frontmatter','YAML 文首信息'],['rule','分隔线'],['insert-toc','插入目录'],['outline','文档大纲'],['source','源码模式','Mod+Slash'],
    ['focus-mode','专注模式','F8'],['typewriter-mode','打字机模式','F9'],['readonly-mode','只读模式'],
    ...Object.entries(paragraphKinds).filter(([id])=>id.startsWith('alert-')),
    ['speech','朗读选区'],['count','统计'],['edit-commands','按范围编辑','F7']
  ]){defaults.set(id,combo);names.set(id,label)}
  const reserved=new Set([
    ...'ACDEFGHJLMNOPQRSTVWXYZ'.split('').map(c=>'Mod+Key'+c),
    ...'ACFGIKLNOPRSTVWZ'.split('').map(c=>'Mod+Shift+Key'+c),
    'Mod+Alt+KeyC','Mod+Alt+KeyI','Mod+Alt+KeyV','Mod+Alt+KeyL',
    'Mod+Alt+KeyT','Mod+Alt+KeyU','Mod+Alt+KeyM','Mod+Alt+KeyQ'
  ]);
  function problem(map,id,combo){
    if(!names.has(id)||typeof combo!=='string')return '未知命令';
    if(!combo)return '';
    if(!/^(?:(?:Mod\+(?:Alt\+)?(?:Shift\+)?)(?:Key[A-Z]|Digit[0-9]|Slash|Backslash|Period)|(?:Shift\+)?F(?:[1-9]|1[0-2]))$/.test(combo))
      return '请使用 Ctrl 或 ⌘ 配合字母、数字、句点、斜线或反斜线，也可用 F1–F12';
    if(reserved.has(combo))return '该组合键已为系统或编辑器保留';
    for(const [other,assigned] of map){
      if(other!==id&&assigned===combo)return '已用于「'+names.get(other)+'」，请先取消原绑定';
    }
    return '';
  }
  function read(){
    const map=new Map(defaults);
    try{
      const raw=JSON.parse(localStorage.getItem(key));
      if(!raw||Array.isArray(raw)||typeof raw!=='object')return map;
      for(const id of defaults.keys())if(Object.hasOwn(raw,id))map.set(id,raw[id]);
      for(const [id,chord] of map)if(problem(map,id,chord))return new Map(defaults);
    }catch{}
    return map;
  }
  function chord(e){
    if(!e.code||e.ctrlKey&&e.metaKey)return '';
    return (e.ctrlKey||e.metaKey?'Mod+':'')+(e.altKey?'Alt+':'')+(e.shiftKey?'Shift+':'')+e.code;
  }
  // A layout may produce Ctrl+C from the physical KeyI (e.g. Dvorak).
  // Keep the layout's reserved commands available before applying either
  // a custom assignment or the editor's physical default.
  const defaultKeys=new Map([...defaults].map(([id,combo])=>[combo,id]));
  const symbols=new Map([['Slash','/'],['Backslash','\\'],['Period','.']]);
  function logical(e){
    if(!(e.ctrlKey||e.metaKey)||e.ctrlKey&&e.metaKey)return '';
    let code;
    if(/^[a-z]$/i.test(e.key))code='Key'+e.key.toUpperCase();
    else if(/^[0-9]$/.test(e.key))code='Digit'+e.key;
    else for(const [token,glyph] of symbols)if(e.key===glyph)code=token;
    return code?'Mod+'+(e.altKey?'Alt+':'')+(e.shiftKey?'Shift+':'')+code:'';
  }
  function editorKey(e){
    const key=e.key.toLowerCase();
    if(!(e.ctrlKey||e.metaKey)||e.ctrlKey&&e.metaKey||
       e.target!==document.body&&e.target.id!=='stream-selection'&&!paper.contains(e.target))return key;
    const layout=logical(e);
    if(reserved.has(layout))return key;
    const physical=chord(e);
    if(physical&&defaultKeys.has(physical)){
      if(symbols.has(e.code))return symbols.get(e.code);
      if(/^(?:Key|Digit)/.test(e.code))return e.code.at(-1).toLowerCase();
    }
    // A moved default must not reappear via the old printed character
    // when a different physical key produces it on the current layout.
    return removed.has(layout)?'':key;
  }
  function show(combo){
    const mac=/Mac/.test(navigator.platform);
    return combo?combo.replace('Mod+',mac?'⌘ + ':'Ctrl + ').replace('Alt+',mac?'⌥ + ':'Alt + ')
      .replace('Shift+','Shift + ').replace(/Key|Digit/,'').replace('Period','.').replace('Backslash','\\').replace('Slash','/'):'未设置';
  }
  let bindings=read(),edited=new Map(),removed=new Set();
  function refresh(){
    edited=new Map();removed=new Set();
    for(const [id,combo] of bindings){
      const native=defaults.get(id);
      if(combo===native)continue;
      if(combo)edited.set(combo,id);
      if(native)removed.add(native);
    }
  }
  refresh();
  function cellShortcut(event){
    const layout=logical(event),combo=chord(event)||layout;
    if(!combo||reserved.has(layout)||!event.cancelable||event.target!==document.activeElement)return;
    let action=edited.get(combo);
    if(!action&&!removed.has(combo)){
      action=combo==='Mod+Shift+Backquote'?(event.metaKey?'code':'strike'):defaultKeys.get(combo);
    }
    // A relocated default stays disabled. Never send a paragraph or
    // block command to the Markdown surrounding the selected cell.
    if(!macGridFormat.accepts(action)&&!removed.has(combo))return;
    event.preventDefault();event.stopImmediatePropagation();
    if(action&&!event.repeat)macGridFormat.handle(action);
  }
  window.addEventListener('keydown',event=>{
    const custom=edited.size||removed.size;
    if(!custom&&!event.metaKey&&!event.ctrlKey||event.defaultPrevented||shortcutTextInput(event)||
       composing||switching||pageBusy||document.querySelector('dialog[open]'))return;
    if(typeof macGridFormat!=='undefined'&&macGridHistory.owns(event.target))return cellShortcut(event);
    if(!custom||event.target.closest?.('input,select,[contenteditable=true],button,[role=dialog]'))return;
    const remote=event.target.id==='stream-selection';
    if(!remote&&event.target!==document.body&&!paper.contains(event.target))return;
    const combo=chord(event),id=edited.get(combo);
    if(!id&&!removed.has(combo)||reserved.has(logical(event)))return;
    const unsupported=remote&&id&&!streamSelection.acceptsShortcut(id);
    if(unsupported&&!removed.has(combo))return;
    event.preventDefault();event.stopImmediatePropagation();
    if(!id||event.repeat||unsupported)return;
    if(active?.block?.kind==='code'&&!state.raw&&!['outline','source','count','focus-mode','typewriter-mode','readonly-mode'].includes(id))
      return notify('请先离开代码块');
    executeEditorCommand(id);
  },true);
  function attach(panel,restore){
    const open=document.createElement('button');
    open.textContent='自定义快捷键…';open.id='shortcuts';
    open.onclick=()=>{restore();dialog()};
    panel.append(open);
  }
  function dialog(){
    if(document.querySelector('dialog[open]'))return;
    const draft=new Map(bindings);
    const box=document.createElement('dialog');box.id='shortcuts-panel';
    box.setAttribute('aria-labelledby','shortcut-title');
    box.innerHTML='<strong id="shortcut-title">编辑快捷键</strong>'+
      '<label>命令<select aria-label="选择命令"></select></label>'+
      '<label>快捷键<input readonly aria-label="录入快捷键" placeholder="点这里后按组合键"></label>'+
      '<output role="status"></output><small>按物理键位记录，输入 / 的 Shift+7 与独立的 Slash 键分开。点「保存」后对正文生效。系统和浏览器会优先处理部分按键，Mac 菜单快捷键可在系统设置调整。</small>'+
      '<div><button>取消绑定</button><button>全部恢复默认</button><button>键位 JSON…</button></div>'+
      '<div><button>取消</button><button>保存</button></div>';
    const select=box.querySelector('select'),input=box.querySelector('input'),note=box.querySelector('output');
    const [remove,reset,profile,cancel,save]=box.querySelectorAll('button');
    function labels(){
      for(const opt of select.options)opt.textContent=names.get(opt.value)+'　'+show(draft.get(opt.value));
      input.value=show(draft.get(select.value));
      note.textContent='默认键位 '+show(defaults.get(select.value));
      save.disabled=false;
    }
    for(const [id,label] of names)select.add(new Option(label,id));
    labels();select.onchange=labels;
    input.onkeydown=e=>{
      if(e.key==='Escape'||e.key==='Tab'||e.defaultPrevented||shortcutTextInput(e))return;
      e.preventDefault();e.stopPropagation();
      if(e.repeat||['Alt','Shift','Control','Meta'].includes(e.key))return;
      const combo=chord(e),issue=reserved.has(logical(e))?'该组合键在当前布局中已保留':
        combo?problem(draft,select.value,combo):'此组合不可用';
      if(issue){note.textContent=issue;save.disabled=true;return}
      draft.set(select.value,combo);labels();
    };
    remove.onclick=()=>{draft.set(select.value,'');labels()};
    reset.onclick=()=>{for(const [id,combo] of defaults)draft.set(id,combo);labels()};
    profile.onclick=()=>shortcutProfile({box,defaults,names,draft,problem,selected:select.value,apply:values=>{
      for(const [id,combo] of values)draft.set(id,combo);
      labels();
      const count=[...draft].filter(([id,combo])=>defaults.get(id)!==combo).length;
      note.textContent='已载入 '+count+' 项自定义键位，点「保存」后生效';
    }});
    cancel.onclick=()=>box.close();
    save.onclick=()=>{
      bindings=draft;refresh();box.close();
      const settings=Object.fromEntries([...bindings].filter(([id,chord])=>chord!==defaults.get(id)));
      try{localStorage.setItem(key,JSON.stringify(settings))}catch{notify('快捷键仅在当前窗口生效')}
    };
    box.onclose=()=>box.remove();
    document.body.append(box);box.showModal();input.focus();
  }
  return {attach,editorKey,taken:combo=>edited.has(combo)};
})();
