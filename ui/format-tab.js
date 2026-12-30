// Use the same UTF-16 ranges as the active paragraph. A command can be
// delivered between input and the next paint, before a layout is mounted.
const macInlineTab=(()=>{
  const mac=desktop&&window.__rillMac===true;
  const options={formats:false,closers:false};
  function panel(host){
    if(!mac)return;
    const row=document.createElement('section');
    row.className='theme-options';row.id='smart-tab';
    row.setAttribute('role','group');row.setAttribute('aria-label','智能 Tab');
    row.innerHTML='<span>智能 Tab</span>';
    for(const [name,label,hint] of [
      ['formats','退出行内格式','Tab 移到当前格式之后，⇧Tab 移到之前。每次退出一层。'],
      ['closers','跳过右括号和后引号','紧靠右括号或后引号时，按 Tab 移到它后面。']
    ]){
      const key='rillmark.tab.'+name;
      try{options[name]=localStorage.getItem(key)==='1'}catch{}
      const button=document.createElement('button');
      button.id='tab-'+name;button.type='button';button.title=hint;button.textContent=label;
      button.setAttribute('aria-pressed',String(options[name]));
      button.onclick=()=>{
        options[name]=!options[name];
        button.setAttribute('aria-pressed',String(options[name]));
        try{localStorage.setItem(key,options[name]?'1':'0')}catch{}
      };
      row.append(button);
    }
    host.append(row);
  }
  function equations(field,text){
    if(!state.inline||text.length>32000)return [];
    if(field===active?.field&&canLocateInline(active.block.kind,text))return activeInlineRanges(field);
    if(!text.includes('\\(')&&!(syntaxFeatures.legacy&&text.includes('$')))return [];
    // In source mode and decoded cells the displayed document has no
    // corresponding render tree. Locate TeX in the field's own coordinates.
    const [group]=call({op:'mathRuns',inline:true,math:{runs:[text],locate:true}});
    return readInlineRanges(text,{group,base:0});
  }
  function bounds(field,at){
    const text=field.value;
    const layout=field===active?.field&&active.inlineLayout;
    if(layout?.source===text){
      const run=layout.runs?.findLast(r=>r.tag!=='punctuation'&&r.start<at&&at<r.end);
      if(run)return [run.start,run.end];
    }
    // The equation editor also knows about parenthesized and legacy TeX.
    for(const {start,end} of equations(field,text)){
      const width=text[start-1]==='$'?1:2;
      if(start-width<at&&at<end+width)return [start-width,end+width];
    }
    return call({op:'inlineTab',text,start:at,inline:state.inline,syntax:syntaxFeatures,references:inlineReferences(text)});
  }
  function closer(text,at){
    if(!/^[)\]}"'）］｝】〕〉》」』〗〙〛”’»›]$/u.test(text[at]??''))return false;
    // A literal escaped quote and a contraction are part of the word.
    if(/['’]/.test(text[at])&&/[\p{L}\p{N}]/u.test(text[at-1]??'')&&/[\p{L}\p{N}]/u.test(text[at+1]??''))return false;
    let start=at;
    while(start>0&&text[start-1]==='\\')start--;
    return (at-start)%2===0;
  }
  function move(e,field){
    if(!mac||e.key!=='Tab'||e.altKey||e.ctrlKey||e.metaKey||
        e.isComposing||e.keyCode===229||e.defaultPrevented||composing||state.readOnly||
        pageBusy||switching||!field||field!==e.target)return false;
    if(field.selectionStart!==field.selectionEnd){
      const layout=field===active?.field&&active.inlineLayout;
      if(options.formats&&layout?.source===field.value&&active.node.querySelector('.inline-sheet .mac-picture-source')){
        const image=layout.runs.find(r=>r.image&&r.start<=field.selectionStart&&r.end>=field.selectionEnd);
        if(image){
          const at=e.shiftKey?image.start:image.end;
          e.preventDefault();
          field.setSelectionRange(at,at);
          markCaret();styleField();showCaret();
          return true;
        }
      }
      const math=options.formats&&macGridLive?.selectedMath(field);
      if(!math)return false;
      const exit=e.shiftKey?math.start:math.end;
      e.preventDefault();
      field.setSelectionRange(exit,exit);
      macGridLive.refresh();
      return true;
    }
    const at=field.selectionStart;
    const skip=options.closers&&!e.shiftKey&&closer(field.value,at);
    if(!skip&&(!options.formats||!at||at===field.value.length||!/[~*_^\x60$\[<!=\\]/.test(field.value)))return false;
    let pair;
    try{pair=bounds(field,at)}catch{return false}
    if(pair&&pair[0]===pair[1])return false;
    let end;
    if(options.formats&&pair&&pair[0]<at&&at<pair[1])end=pair[e.shiftKey?0:1];
    else if(skip)end=at+1;
    else return false;
    e.preventDefault();
    field.setSelectionRange(end,end);
    if(field===active?.field){
      markCaret();if(!state.raw)styleField();showCaret();
    }
    return true;
  }
  // Register after emoji completion and fence editing, before list indentation.
  hooks.key.push((e,key)=>{
    if(key!=='tab'||!mac||!active?.field||active.block.literal||active.block.rawLiteral||
       !state.raw&&!['paragraph','heading','quote','list'].includes(active.block.kind)&&
       !active.node.querySelector('.inline-sheet .mac-picture-source'))return false;
    return move(e,active.field);
  });
  // The input value has already decoded escaped pipes. Use that coordinate
  // system throughout and leave the Markdown row and its padding untouched.
  function cell(e){
    if(!e.target.matches(':is(input,textarea.mac-grid-lines)[data-row][data-col]')||!move(e,e.target))return false;
    e.stopPropagation();
    return true;
  }
  function literal(){
    return mac&&!options.formats&&!state.raw&&!active?.block.literal&&
      ['paragraph','heading','quote','list'].includes(active?.block.kind)?'\t':'    ';
  }
  return {panel,cell,literal,get formats(){return options.formats}};
})();
