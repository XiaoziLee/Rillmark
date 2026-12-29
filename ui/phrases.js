// Shortcuts belong to this installation. Never import system replacements,
// infer phrases from a document, or send the list through the native bridge.
const localPhrases=(()=>{
  const storage='rillmark.phrases.v1',limit=128;
  const validKey=s=>typeof s==='string'&&s.length<=32&&/^;?[\p{L}\p{N}][\p{L}\p{N}\p{M}_-]*$/u.test(s);
  const validValue=s=>typeof s==='string'&&s.length<=512&&s.trim()&&!/[\p{Cc}\u2028\u2029]/u.test(s);
  function decode(raw){
    try{
      const data=JSON.parse(raw);
      if(typeof data?.enabled==='boolean'&&Array.isArray(data.items)&&data.items.length<=limit&&
        data.items.every(x=>validKey(x?.key)&&validValue(x.value)&&typeof x.enabled==='boolean')&&
        new Set(data.items.map(x=>x.key)).size===data.items.length)return data;
    }catch{}
    return {enabled:false,items:[]};
  }
  let stored=null,view,temporary=false;
  try{stored=localStorage.getItem(storage)}catch{}
  let settings=decode(stored);
  function install(group){
    const launch=document.createElement('button');
    launch.id='phrases-open';launch.type='button';launch.textContent='本地短语替换…';
    launch.onclick=open;group.append(launch);
    resetHooks.push(()=>view?.close());
    window.addEventListener('storage',e=>{
      if(e.key===storage||e.key===null)refresh();
    });
  }
  function refresh(){
    let next;
    try{next=localStorage.getItem(storage)}catch{return false}
    if(next===stored)return false;
    stored=next;settings=decode(stored);temporary=false;
    if(view?.open){
      view.close();notify('其他窗口已修改短语表，请重新打开后再编辑');
    }
    return true;
  }
  function open(){
    if(view?.open||switching||composing||document.querySelector('dialog[open]'))return;
    refresh();
    const dialog=view=document.createElement('dialog');
    dialog.id='phrases';dialog.setAttribute('aria-label','本地短语替换');
    dialog.innerHTML='<div><strong>本地短语替换</strong><button id="phrases-toggle"></button></div>'+
      '<p>在正文里输入独立的缩写，再敲空格或常用标点展开。区分大小写，支持撤销。短语仅保存在本机。</p>'+
      '<form autocomplete="off"><label>缩写<input id="phrase-short" placeholder="例如 omw" maxlength="32" spellcheck="false" autocapitalize="off"></label>'+
      '<label>替换为<input id="phrase-long" placeholder="我在路上" maxlength="512" spellcheck="false"></label>'+
      '<button id="phrase-add" type="submit">添加</button></form>'+
      '<div><output role="status"></output><button id="phrase-cancel" hidden>取消编辑</button></div>'+
      '<ul id="phrase-list"></ul><div><small></small><button id="phrase-done">完成</button></div>';
    const find=selector=>dialog.querySelector(selector);
    const key=find('#phrase-short'),value=find('#phrase-long'),status=find('output'),toggle=find('#phrases-toggle');
    const cancel=find('#phrase-cancel'),save=find('#phrase-add'),list=find('ul');
    let editing=null,ime=false;
    function clear(){
      editing=null;key.value=value.value='';cancel.hidden=true;save.textContent='添加';status.textContent='';
    }
    function change(next){
      if(refresh())return;
      settings=next;
      try{
        const encoded=JSON.stringify(next);
        localStorage.setItem(storage,encoded);stored=encoded;temporary=false;
      }catch{temporary=true}
      render();
    }
    function render(){
      const {items,enabled}=settings;
      toggle.textContent=enabled?'停用短语替换':'启用短语替换';
      toggle.setAttribute('aria-pressed',String(enabled));
      list.replaceChildren();
      for(const item of items){
        const row=document.createElement('li'),title=document.createElement('span');
        title.textContent=item.key+' → '+item.value;title.title=title.textContent;
        row.append(title);list.append(row);
        function action(label,run){
          const button=document.createElement('button');
          button.textContent=label;button.onclick=run;
          button.setAttribute('aria-label',label+' '+item.key);
          row.append(button);return button;
        }
        const toggleItem=action(item.enabled?'停用':'启用',()=>{
          change({...settings,items:items.map(x=>x===item?{...x,enabled:!x.enabled}:x)});
        });
        toggleItem.setAttribute('aria-pressed',String(item.enabled));
        action('编辑',()=>{
          editing=item.key;key.value=item.key;value.value=item.value;value.select();value.focus();
          cancel.hidden=false;save.textContent='保存';status.textContent='';
        });
        action('删除',()=>{
          if(editing===item.key)clear();
          change({...settings,items:items.filter(x=>x!==item)});
        });
      }
      find('small').textContent=temporary?'存储不可用，仅当前窗口有效':
        items.length+' / '+limit+' 条'+(enabled?' · 已启用':' · 已停用');
    }
    toggle.onclick=()=>change({...settings,enabled:!settings.enabled});
    cancel.onclick=()=>{clear();key.focus()};
    dialog.oncompositionstart=()=>{ime=true};
    dialog.oncompositionend=()=>{ime=false};
    dialog.onkeydown=e=>{
      e.stopPropagation();
      if((ime||e.isComposing||e.keyCode===229)&&e.key==='Enter')e.preventDefault();
    };
    find('form').onsubmit=e=>{
      e.preventDefault();if(ime)return;
      const k=key.value,v=value.value,{items}=settings;
      if(!validKey(k))return status.textContent='请用中英文或数字开头，可加 ; 前缀、中划线或下划线';
      if(!validValue(v))return status.textContent='请输入单行替换文字';
      if(items.some(x=>x.key===k&&k!==editing))return status.textContent='此缩写已存在';
      if(!editing&&items.length>=limit)return status.textContent='短语表已满';
      const next=editing?items.map(x=>x.key===editing?{key:k,value:v,enabled:x.enabled}:x):
        [...items,{key:k,value:v,enabled:true}];
      clear();change({...settings,items:next});key.focus();
    };
    editorDismissal(dialog,find('#phrase-done'),active?.field,()=>{if(view===dialog)view=null});
    render();document.body.append(dialog);dialog.showModal();key.focus();
  }

  // A partial stream fragment may actually be inside a fence opened on
  // another page. Never expand text with an unknown Markdown context.
  function prose(text,start,end){
    const prefix=text.slice(0,start);
    if(!/(?:^|[\s，。！？、；：‘“（【「『(])$/u.test(prefix)||
       /^[\p{L}\p{M}\p{N}_@/\\-]/u.test(text.slice(end)))return false;
    if(prefix.includes('$$')||/<(?:code|pre|math)\b/i.test(prefix))return false;
    try{
      // The smart-quote planner sees unfinished spans, including a backtick
      // or TeX delimiter that hasn't acquired its matching end yet.
      if(!call({op:'smartKey',text:prefix,value:'"'}))return false;
      // Run the same Rust prose classifier for non-Latin shortcuts too.
      // Substitute only in this bounded probe, preserving offsets up to start.
      const marker='PhraseProbe',sample=prefix+marker+text.slice(end);
      return call({op:'spellWords',text:sample}).some(([a,b])=>a===start&&b===a+marker.length);
    }catch{return false}
  }
  let justComposed,release;
  paper.addEventListener('compositionend',e=>{
    if(!settings.enabled)return;
    justComposed=e.target;clearTimeout(release);
    release=setTimeout(()=>{justComposed=null},150);
  },true);
  paper.addEventListener('keydown',e=>{
    if(!e.isComposing&&e.keyCode!==229)justComposed=null;
  },true);
  paper.addEventListener('beforeinput',e=>{
    const f=e.target;
    if(!settings.enabled||e.defaultPrevented||!e.cancelable||e.inputType!=='insertText'||
       e.data?.length!==1||!' 　，。！？、；：,.!?'.includes(e.data)||composing||e.isComposing||
       justComposed===f||state.raw||state.readOnly||switching||pageBusy||f!==active?.field||
       active.inlineEquation||active.block?.partial||active.block?.literal||
       !['paragraph','heading','quote','list','footnote'].includes(active.block?.kind)||
       f.textLength>32768||f.selectionStart!==f.selectionEnd)return;
    const end=f.selectionStart,text=f.value;
    const item=settings.items.find(x=>x.enabled&&text.endsWith(x.key,end)&&prose(text,end-x.key.length,end));
    if(!item)return;
    e.preventDefault();
    const start=end-item.key.length,insert=item.value+e.data;
    const before=active.start+end,after=active.start+start+insert.length;
    editCommands.record([before,before,'forward'],[after,after,'forward'],()=>{
      f.setRangeText(insert,start,end,'end');syncField(false);
    });
    showCaret();
  });
  return {install,prose,validKey,validValue};
})();
