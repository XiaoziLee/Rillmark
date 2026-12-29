// Check a single prose token only after explicit confirmation. Source offsets,
// the surrounding sentence and the original selection stay in this editor.
const macSpelling=(()=>{
  const word=s=>typeof s==='string'&&s.length<=64&&
    /^\p{Script=Latin}[\p{Script=Latin}\p{M}]*(?:['’]\p{Script=Latin}[\p{Script=Latin}\p{M}]*)*$/u.test(s);
  const supported=['auto','en-US','en-GB','fr-FR','de-DE','es-ES','it-IT','pt-BR'];
  let serial=0,box,waiting,languages,preference;
  function install(group,labels,current){
    if(!desktop||!/^Mac/.test(navigator.platform))return;
    languages=labels.filter(([k])=>supported.includes(k));
    preference=current;
    const launch=document.createElement('button');
    launch.type='button';launch.id='spell-word';launch.textContent='检查当前单词拼写…';
    launch.onclick=open;group.append(launch);
    const close=()=>box?.close();
    resetHooks.push(close);pageChanged.push(close);
  }
  function receive(info){waiting?.(info)}
  function open(){
    if(!languages||composing||switching||pageBusy||pendingSave||
       document.querySelector('dialog[open],#find-panel,#page-search'))return;
    const f=active?.field,owner=fileInfo,id=documentId;
    if(state.raw||state.readOnly||f?.tagName!=='TEXTAREA'||!f.isConnected||active.inlineEquation||
       !['paragraph','heading','quote','list','footnote'].includes(active.block?.kind))
      return notify('请先将光标放在可编辑的正文单词内');
    const source=f.value,start=active.start;
    const left=f.selectionStart,right=f.selectionEnd,direction=f.selectionDirection;
    let pair;
    try{
      pair=call({op:'spellWords',text:source}).find(([a,z])=>
        left===right?a<=left&&left<=z:a===left&&z===right);
    }catch(e){return notify(e.message)}
    if(!pair||!word(source.slice(...pair)))return notify('请放置光标或选中一个完整的拉丁字母单词');
    const [a,z]=pair,term=source.slice(a,z);
    const view=box=document.createElement('dialog');
    view.id='mac-spelling';view.setAttribute('aria-label','检查当前单词拼写');
    view.innerHTML='<strong>检查当前单词拼写</strong><mark></mark>'+
      '<small>仅在点击「检查」时，将这个词交给 macOS 拼写服务。不会修改系统词典或语言设置。</small>'+
      '<div><select aria-label="本次检查语言"></select><button id="mac-check">检查</button></div>'+
      '<output role="status"></output><section></section>'+
      '<footer><button id="mac-close">取消</button><button id="mac-apply" disabled>替换</button></footer>';
    view.querySelector('mark').textContent=term;
    const lang=view.querySelector('select'),status=view.querySelector('output');
    const results=view.querySelector('section'),check=view.querySelector('#mac-check');
    const apply=view.querySelector('#mac-apply');
    for(const [value,label] of languages)lang.add(new Option(label,value));
    const initial=preference();lang.value=supported.includes(initial)?initial:'auto';
    let pending=0,choice,timer;
    const valid=()=>view.open&&box===view&&fileInfo===owner&&id===documentId&&
      active?.field===f&&f.isConnected&&active.start===start&&!state.raw&&!state.readOnly&&
      !switching&&!composing&&!pendingSave&&!pageBusy&&f.value===source&&
      state.text.slice(start,active.end)===source;
    function clear(message=''){
      clearTimeout(timer);pending=0;check.disabled=false;apply.disabled=true;choice=null;
      status.textContent=message;results.replaceChildren();
    }
    function stale(){clear('原文或编辑状态已变化，请重新检查')}
    lang.onchange=()=>clear();
    check.onclick=()=>{
      clear('正在检查…');
      if(!valid())return stale();
      serial=serial===0xffffffff?1:serial+1;
      pending=serial;check.disabled=true;
      timer=setTimeout(()=>clear('系统未响应，请重试'),10000);
      try{send('spellWord',{serial,word:term,lang:lang.value})}
      catch{clear('暂时无法使用 macOS 拼写服务')}
    };
    waiting=info=>{
      if(!pending||info.serial!==pending||!view.open||info.documentId!==id)return;
      if(!valid())return stale();
      clear();
      const label=typeof info.language==='string'?info.language+' · ':'';
      if(info.status==='ok')return clear(label+'未发现拼写问题');
      if(info.status==='partial')return clear('系统只标出了部分单词，未提供整词替换');
      if(info.status!=='issue')return clear('此语言暂不可用，请更换检查语言或使用离线校对');
      const values=[...new Set(Array.isArray(info.suggestions)?info.suggestions:[])]
        .filter(value=>word(value)&&value!==term).slice(0,7);
      if(!values.length)return clear(label+'可能有拼写问题，暂无单词建议');
      status.textContent=label+'请选择一个建议';
      for(const value of values){
        const b=document.createElement('button');b.textContent=value;
        b.setAttribute('aria-pressed','false');
        b.onclick=()=>{
          if(!results.contains(b))return;
          for(const child of results.children)child.setAttribute('aria-pressed',String(child===b));
          choice=value;apply.disabled=false;
        };
        results.append(b);
      }
    };
    apply.onclick=()=>{
      if(!choice||!valid())return stale();
      const value=choice,at=start+a;
      view.close();f.focus({preventScroll:true});
      editCommands.record([start+left,start+right,direction],[at,at+value.length,'forward'],()=>{
        f.setRangeText(value,a,z,'select');syncField(false);
      });
      showCaret();
    };
    view.onkeydown=e=>e.stopPropagation();
    editorDismissal(view,view.querySelector('#mac-close'),f,()=>{
      clearTimeout(timer);
      if(box===view)box=waiting=null;
    });
    document.body.append(view);view.showModal();
  }
  return {install,open,receive};
})();
