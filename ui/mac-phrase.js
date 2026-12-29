// Ask AppKit about one explicit selection. Never import a replacement
// dictionary into WebView storage or expand a phrase while typing.
const macPhrase=(()=>{
  let seq=0,view,receive;
  const available=()=>desktop&&/^Mac/.test(navigator.platform);
  function install(group){
    if(!available())return;
    const button=document.createElement('button');
    button.type='button';button.id='system-phrase';
    button.textContent='用系统短语替换选区…';button.onclick=open;
    group.append(button);
    const close=()=>view?.close();
    resetHooks.push(close);pageChanged.push(close);
  }
  function open(){
    if(!available()||switching||composing||pageBusy||pendingSave||
       document.querySelector('dialog[open],#find-panel,#page-search'))return;
    const f=active?.field;
    if(state.raw||state.readOnly||active?.inlineEquation||!f?.isConnected||f.tagName!=='TEXTAREA'||
       active.block?.partial||active.block?.literal||f.textLength>32768||
       !['paragraph','heading','quote','list','footnote'].includes(active.block?.kind))
      return notify('请在可编辑的正文里选择一个完整缩写');
    const a=f.selectionStart,z=f.selectionEnd,dir=f.selectionDirection;
    const source=f.value,key=source.slice(a,z),start=active.start,owner=fileInfo,id=documentId;
    if(!localPhrases.validKey(key)||!localPhrases.prose(source,a,z))
      return notify('请选中一个完整缩写，例如 omw');
    const box=view=document.createElement('dialog');
    box.id='mac-phrase';box.setAttribute('aria-labelledby','mac-phrase-title');
    box.innerHTML='<strong id="mac-phrase-title">系统短语替换</strong><mark></mark>'+
      '<small>点击「查询」以读取这个缩写的 macOS 替换文字。确认后才会写入文稿。</small>'+
      '<output role="status"></output><footer><button autofocus>取消</button>'+
      '<button id="phrase-lookup">查询</button><button id="phrase-apply" disabled>替换</button></footer>';
    box.querySelector('mark').textContent=key;
    const status=box.querySelector('output'),[cancel,lookup,apply]=box.querySelectorAll('button');
    let token,timer,value;
    const valid=()=>view===box&&box.open&&id===documentId&&owner===fileInfo&&
      active?.field===f&&f.isConnected&&active.start===start&&f.value===source&&
      f.selectionStart===a&&f.selectionEnd===z&&state.text.slice(start,active.end)===source&&
      !switching&&!composing&&!pageBusy&&!pendingSave&&!state.readOnly&&!state.raw;
    function reset(message){
      clearTimeout(timer);token=value=null;
      lookup.disabled=false;apply.disabled=true;status.textContent=message;
    }
    const stale=()=>reset('原文或选区已改变，请重新选择');
    lookup.onclick=()=>{
      if(!valid())return stale();
      reset('正在查询…');lookup.disabled=true;
      token=seq=seq===0xffffffff?1:seq+1;
      timer=setTimeout(()=>reset('系统未响应，请重试'),8000);
      try{send('systemPhrase',{key,serial:token})}catch{reset('暂时无法查询系统短语')}
    };
    receive=info=>{
      if(!token||token!==info.serial||info.documentId!==id)return;
      if(!valid())return stale();
      if(!localPhrases.validValue(info.value)||info.value===key)
        return reset('没有找到匹配的单行短语');
      reset(info.value);value=info.value;apply.disabled=false;
    };
    apply.onclick=()=>{
      if(!value||!valid())return stale();
      const result=value,at=start+a;
      box.close();f.focus({preventScroll:true});
      editCommands.record([at,start+z,dir],[at,at+result.length,'forward'],()=>{
        f.setRangeText(result,a,z,'select');syncField(false);
      });
      showCaret();
    };
    editorDismissal(box,cancel,f,()=>{
      clearTimeout(timer);
      if(view===box)view=receive=null;
    });
    box.onkeydown=e=>e.stopPropagation();
    document.body.append(box);box.showModal();
  }
  return {install,open,receive:info=>receive?.(info)};
})();
