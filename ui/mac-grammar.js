// Ask only about the confirmed selection. AppKit has already converted
// sentence-relative ranges to offsets within this exact selection.
const macGrammar=(()=>{
  let serial=0,dialog,route,languages,current;
  const available=()=>desktop&&/^Mac/.test(navigator.platform);
  const boundary=(s,i)=>i===s.length||graphemeAt(s,i)?.[0]===i;
  function install(group,options,preference){
    if(!available())return;
    const supported=['auto','en-US','en-GB','fr-FR','de-DE','es-ES','it-IT','pt-BR'];
    languages=options.filter(([key])=>supported.includes(key));current=preference;
    const launch=document.createElement('button');
    launch.id='check-grammar';launch.type='button';launch.textContent='检查选区语法…';
    launch.onclick=open;group.append(launch);
    const close=()=>dialog?.close();
    resetHooks.push(close);pageChanged.push(close);
  }
  function open(){
    if(!available()||switching||composing||pageBusy||pendingSave||
       document.querySelector('dialog[open],#find-panel,#page-search'))return;
    const f=active?.field;
    if(state.raw||state.readOnly||active?.inlineEquation||!f?.isConnected||f.tagName!=='TEXTAREA'||
       active.block?.partial||active.block?.literal||f.textLength>32768||streamSelection.current||
       !['paragraph','heading','quote','list','footnote'].includes(active.block?.kind))
      return notify('请在可编辑的正文中选择一句话');
    const a=f.selectionStart,z=f.selectionEnd,dir=f.selectionDirection;
    const source=f.value,text=source.slice(a,z),start=active.start,owner=fileInfo,id=documentId;
    if(!localPhrases.validValue(text)||!/\p{L}/u.test(text)||/[<>$\x60\\[\]*_~|{}@]/u.test(text)||
       text.includes('://')||!boundary(source,a)||!boundary(source,z)||!localPhrases.prose(source,a,z))
      return notify('请选择不含 Markdown 标记的单行正文，最多 512 个字符');
    const box=dialog=document.createElement('dialog');
    box.id='mac-grammar';box.setAttribute('aria-labelledby','mac-grammar-title');
    box.innerHTML='<strong id="mac-grammar-title">检查选区语法</strong><p></p>'+
      '<small>点击「检查」会把这段文字交给 macOS 拼写服务。显示首个有提示的句子。</small>'+
      '<label>本次检查语言 <select></select></label>'+
      '<output role="status"></output><section></section><footer><button autofocus>取消</button>'+
      '<button id="grammar-check">检查</button><button id="grammar-apply" disabled>替换</button></footer>';
    const preview=box.querySelector('p'),status=box.querySelector('output');
    const results=box.querySelector('section'),[cancel,check,apply]=box.querySelectorAll('button');
    preview.textContent=text;
    const lang=box.querySelector('select');
    for(const [key,label] of languages)lang.add(new Option(label,key));
    lang.value=languages.some(([key])=>key===current())?current():'auto';
    lang.onchange=()=>reset('');
    let pending,timer,choice;
    const valid=()=>dialog===box&&box.open&&id===documentId&&owner===fileInfo&&
      active?.field===f&&f.isConnected&&active.start===start&&f.value===source&&
      f.selectionStart===a&&f.selectionEnd===z&&state.text.slice(start,active.end)===source&&
      !switching&&!composing&&!pageBusy&&!pendingSave&&!state.readOnly&&!state.raw&&!streamSelection.current;
    function reset(message){
      pending=choice=null;clearTimeout(timer);
      check.disabled=false;apply.disabled=true;status.textContent=message;
      results.replaceChildren();preview.textContent=text;
    }
    const stale=()=>reset('原文或选区已变化，请重新选择');
    check.onclick=()=>{
      if(!valid())return stale();
      reset('正在检查…');check.disabled=true;
      pending=serial=serial===0xffffffff?1:serial+1;
      timer=setTimeout(()=>reset('系统未响应，请重试'),10000);
      try{send('checkGrammar',{text,serial:pending,lang:lang.value})}catch{reset('暂时无法检查语法')}
    };
    route=info=>{
      if(!pending||pending!==info.serial||info.documentId!==id)return;
      if(!valid())return stale();
      if(info.status==='none')return reset('系统未标出问题，部分语言可能不支持语法检查');
      if(info.status!=='issues'||!Array.isArray(info.issues))return reset('系统暂时没有可用的语法提示');
      reset('');
      for(const item of info.issues.slice(0,6)){
        const {start:i,end:j,suggestions,description}=item??{};
        if(!Number.isSafeInteger(i)||!Number.isSafeInteger(j)||i<0||j<=i||j>text.length||
           !boundary(text,i)||!boundary(text,j))continue;
        const old=text.slice(i,j),group=document.createElement('div');
        const heading=document.createElement('b');heading.textContent=old;group.append(heading);
        if(localPhrases.validValue(description)){
          const detail=document.createElement('small');detail.textContent=description;group.append(detail);
        }
        const options=new Set(Array.isArray(suggestions)?suggestions.slice(0,5):[]);
        for(const next of options){
          if(!localPhrases.validValue(next)||next.length>256||next===old)continue;
          const b=document.createElement('button');b.textContent=next;
          b.setAttribute('aria-pressed','false');
          b.onclick=()=>{
            if(!results.contains(b))return;
            if(!valid())return stale();
            for(const child of results.querySelectorAll('button'))
              child.setAttribute('aria-pressed',String(child===b));
            const mark=document.createElement('mark');mark.textContent=next;
            preview.replaceChildren(text.slice(0,i),mark,text.slice(j));
            choice={i,j,next};apply.disabled=false;
          };
          group.append(b);
        }
        if(group.children.length>1)results.append(group);
      }
      if(!results.children.length)return reset('系统反馈的位置无效，请重新选择');
      status.textContent=results.querySelector('button')?'选择建议可预览修改':'系统只提供了说明，请自行修改';
    };
    apply.onclick=()=>{
      if(!choice||!valid())return stale();
      const {i,j,next}=choice,at=start+a+i;
      box.close();f.focus({preventScroll:true});
      editCommands.record([start+a,start+z,dir],[at,at+next.length,'forward'],()=>{
        f.setRangeText(next,a+i,a+j,'select');syncField(false);
      });
      showCaret();
    };
    editorDismissal(box,cancel,f,()=>{
      clearTimeout(timer);if(dialog===box)dialog=route=null;
    });
    box.onkeydown=e=>e.stopPropagation();
    document.body.append(box);box.showModal();
  }
  return {install,open,receive:info=>route?.(info)};
})();
