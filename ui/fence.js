function insertCodeFence(){
  if(pageBusy||state.readOnly||composing)return;
  insertBlock('```\n\n```',4);
  if(!state.raw)applyCodeLanguage('menu');
}
function applyCodeLanguage(origin){
  const field=active?.field;
  if(!field||active.block.kind!=='code'||active.block.literal)return;
  const text=field.value,fence=completeFence(text);
  if(!fence||fence.language||fence.body!==field.selectionStart||fence.bodyEnd!==fence.body)return;
  const value=codePreferences.language(origin);
  if(!value)return;
  // Keep automatic completion separate from creating the fence. One Undo
  // removes just the language. Backspace at the initial caret does the same.
  const edit=call({op:'fenceEdit',action:'language',text,value,start:fence.body,end:fence.body});
  const at=active.start+fence.body,pos=active.start+edit.start;
  if(desktop&&window.__rillMac===true)
    editCommands.record([at,at,'none'],[pos,pos,'none'],()=>replaceActive(edit.text));
  else replaceActive(edit.text);
  draw(pos);
  if(active?.field?.value===edit.text)active.insertedLanguage={text,at:fence.body};
}
hooks.start.push(()=>button('#tools','代码块','插入代码块 (⌘⌥C / Ctrl+Shift+K)',insertCodeFence,'insert-code-block'));
function selectCodeBody(){
  const field=active?.field;
  if(!field||document.activeElement!==field||state.raw||active.block.kind!=='code')return false;
  if(active.block.literal)return streamLiteral.select(active.block);
  const fence=completeFence(field.value);
  if(!fence)return false;
  field.setSelectionRange(fence.body,fence.bodyEnd);
  markCaret();
  return true;
}
function editCodeBlock(block,action){
  if(!block?.node?.isConnected||state.raw||state.readOnly||pageBusy||composing||switching)return;
  const field=active?.block===block&&active.field;
  if(block.literal&&(!field||block.kind!=='code'))return;
  const text=field?field.value:state.text.slice(block.start,block.end);
  const [start,end]=field?selection():[0,0];
  if(action==='newline'&&desktop&&window.__rillMac===true)action='mac-newline';
  try{
    const edit=block.literal?streamLiteral.edit(block,text,start,end,action):
      call({op:'fenceEdit',text,start,end,action,value:codePreferences.widthFor(completeFence(text)?.language)});
    if(!edit)return;
    if(!field){
      if(edit.text!==text){
        replaceRange(block.start,block.end,edit.text);
        draw();
      }
      return;
    }
    const base=active.start,direction=field.selectionDirection;
    if(edit.text!==text){
      editCommands.record([base+start,base+end,direction],[base+edit.start,base+edit.end,direction],
        ()=>replaceActive(edit.text));
      field.value=edit.text;
    }
    field.focus({preventScroll:true});
    field.setSelectionRange(edit.start,edit.end,direction);
    markCaret();styleField();
    if(edit.start===edit.end)showCaret();
  }catch(error){notify(error.message)}
}
hooks.key.push((e,key,mod)=>{
  const f=active?.field;
  if((e.ctrlKey&&e.shiftKey&&!e.altKey&&key==='k'||e.metaKey&&e.altKey&&!e.ctrlKey&&!e.shiftKey&&
    (e.code==='KeyC'||!e.code&&key==='c'))
    &&(e.target===f||e.target===document.body)){
    e.preventDefault();
    if(!e.repeat)insertCodeFence();
    return true;
  }
  if(mod&&key==='a'&&!e.shiftKey&&!e.altKey&&selectCodeBody()){
    e.preventDefault();
    return true;
  }
  if(e.target!==f||!f||state.raw||state.readOnly||pageBusy)return false;
  const adjust=mod&&!e.shiftKey&&!e.altKey&&(key==='['||key===']');
  const auto=!mod&&e.altKey&&e.shiftKey&&e.code==='KeyF';
  if((adjust||auto)&&active.block.kind==='code'&&(active.block.literal||completeFence(f.value))){
    e.preventDefault();
    editCodeBlock(active.block,auto?'autoIndent':key==='['?'outdent':'indent');
    return true;
  }
  if(mod||e.altKey)return false;
  if(key==='backspace'&&!e.shiftKey&&active.insertedLanguage&&
      f.selectionStart===f.selectionEnd&&f.selectionStart===completeFence(f.value)?.body){
    e.preventDefault();
    const {text,at}=active.insertedLanguage;
    replaceActive(text);
    draw(active.start+at);
    return true;
  }
  const newline=key==='enter'&&!e.shiftKey;
  if(active.block.literal){
    if(active.block.kind!=='code'||key!=='tab'&&!(newline&&streamLiteral.canContinue(active.block,f)))return false;
    e.preventDefault();
    editCodeBlock(active.block,newline?'newline':e.shiftKey?codePreferences.shiftTab:'indent');
    return true;
  }
  if((key==='tab'||newline)&&active.block.kind==='code'){
    const fence=completeFence(f.value);
    if(!fence)return false;
    const [start,end]=selection();
    if(newline&&(start<fence.body||end>=fence.close))return false;
    if(end<fence.body||start>=fence.close)return true;
    e.preventDefault();
    editCodeBlock(active.block,newline?'newline':e.shiftKey?codePreferences.shiftTab:'indent');
    return true;
  }
  if(key!=='enter'||e.shiftKey)return false;
  if(f.selectionStart!==f.value.length||!/^(`{3,}|~{3,})[^\n]*$/.test(f.value))return false;
  let edit;
  try{edit=call({op:'fence',text:f.value})}catch{return false}
  e.preventDefault();
  const pos=active.start+edit.start;
  const language=completeFence(edit.text)?.language;
  replaceActive(edit.text);
  draw(pos);
  if(language)codePreferences.remember(language);
  else applyCodeLanguage('typing');
  return true;
});
(() => {
  // Cap both the number of DOM nodes and the amount scanned on a redraw.
  // Each render creates its own blocks array, including after switching files.
  const budgets = new WeakMap();
  function highlight(code,lang,budget) {
    if (!budget.spans || !budget.chars) return;
    const text = code.textContent;
    if (!text || text.length > 65536 || text.length > budget.chars) return;
    budget.chars -= text.length;
    const spans = call({op:'highlight',text,value:lang});
    if (!spans.length || spans.length > budget.spans) return;
    budget.spans -= spans.length;
    const view = document.createDocumentFragment();
    let at = 0;
    for (const [start,end,kind] of spans) {
      if (at < start) view.append(text.slice(at,start));
      const token = document.createElement('span');
      token.className = 'syntax-' + kind;
      token.textContent = text.slice(start,end);
      view.append(token);
      at = end;
    }
    if (at < text.length) view.append(text.slice(at));
    code.replaceChildren(view);
  }
  hooks.start.push(()=>installMacFence(highlight),()=>installMacHTML(highlight));
  hooks.mount.push((node,b) => {
    if (!b.html.includes('language-')) return;
    for (const code of node.querySelectorAll('pre > code[class]')) {
      const lang = code.className.match(/^language-(.+)$/)?.[1];
      if (!lang) continue;
      if (b.kind === 'code'&&!b.literal) node.dataset.language = lang;
      if (lang.length > 32) continue;
      if (!budgets.has(blocks)) budgets.set(blocks,{chars:256*1024,spans:12000});
      highlight(code,lang,budgets.get(blocks));
    }
  });
})();

// Controls are siblings of the code, never part of the selectable program.
function completeFence(text){
  const eol=text.indexOf('\n');
  if(eol<0)return;
  const opening=/^ {0,3}(\x60{3,}|~{3,})[ \t]*([^ \t]*)/.exec(text.slice(0,eol));
  if(!opening)return;
  const end=text.length-Number(text.endsWith('\n'));
  const close=text.lastIndexOf('\n',end-1)+1;
  if(close<=eol)return;
  const closing=/^ {0,3}(\x60{3,}|~{3,})[ \t]*$/.exec(text.slice(close,end));
  if(!closing||!closing[1].startsWith(opening[1]))return;
  // Exactly one newline separates the final source line from the closing
  // marker. Keep every other blank line, tab and trailing space verbatim.
  const body=eol+1;
  return {language:opening[2],body,bodyEnd:Math.max(body,close-1),close};
}

(()=>{
  const {languages}=codePreferences;
  function control(name,label){
    const button=document.createElement('button');
    button.className=name;
    button.type='button';
    button.textContent=label;
    return button;
  }
  let numbered=false;
  try{numbered=localStorage.getItem('rillmark.code.lines')==='on'}catch{}
  function showLines(node,text,info){
    codePreferences.tabSize(node,info?.language);
    const enabled=!!info&&numbered;
    const mode=codePreferences.wrap;
    const count=enabled?text.slice(info.body,info.close).split('\n').length-1:0;
    const wrap=mode==='wrap'&&(!enabled||count<=4096&&text.length<=128*1024);
    node.classList.toggle('fence-scroll',!!info&&!wrap&&(mode==='scroll'||enabled));
    node.classList.toggle('fence-wrap',!!info&&wrap);
    node.classList.toggle('numbered',enabled);
    node.querySelector('.fence-lines')?.setAttribute('aria-pressed',String(numbered));
    let gutter=node.querySelector(':scope > .fence-gutter');
    if(!enabled){
      gutter?.remove();
      node.style.removeProperty('--line-digits');
      return;
    }
    if(!gutter){
      gutter=document.createElement('div');
      gutter.setAttribute('aria-hidden','true');
      gutter.className='fence-gutter';
      node.prepend(gutter);
    }
    const editing=node.classList.contains('editing');
    const key=(editing?'edit':'view')+(wrap?'wrap':'scroll')+count;
    if(gutter.dataset.rows===key&&(!wrap||gutter.source===text))return;
    gutter.dataset.rows=key;
    gutter.source=wrap?text:null;
    node.style.setProperty('--line-digits',String(count).length+'ch');
    if(wrap){
      // The hidden second grid track reflows each physical line with the
      // same font, width and tabs as its visible counterpart. No code spans
      // are split or measured on scroll, zoom or window resize.
      const source=editing?text.slice(0,info.close):node.querySelector('pre code')?.textContent??'';
      const rows=document.createDocumentFragment();
      for(const [i,line] of source.split('\n').slice(0,-1).entries()){
        const row=document.createElement('span');
        row.dataset.line=line;
        row.textContent=String(editing?i:i+1);
        if(editing&&i===0)row.style.visibility='hidden';
        rows.append(row);
      }
      gutter.replaceChildren(rows);
      return;
    }
    // The editable field includes the opening marker. Its header has no
    // line number, so line 1 stays aligned with the same source in both views.
    gutter.textContent=(editing?'\n':'')+Array.from({length:count},(_,i)=>i+1).join('\n');
  }
  function toggleLines(event){
    const button=event.currentTarget;
    const top=state.large||state.dense?button.getBoundingClientRect().top:null;
    numbered=!numbered;
    try{localStorage.setItem('rillmark.code.lines',numbered?'on':'off')}catch{}
    refreshLines();
    // Enabling numbers can switch a wrapped long line to horizontal scroll.
    // Keep the clicked tool in view when the run loses thousands of pixels.
    if(top!==null&&button.isConnected)scrollPane.scrollTop+=button.getBoundingClientRect().top-top;
  }
  function refreshLines(){
    for(const row of blocks){
      if(row.kind!=='code'||!row.node)continue;
      if(row.literal)streamLiteral.syncWrap(row.node,row.literal.language);
      else{
        if(!row.node.querySelector('.fence-tools'))continue;
        const text=state.text.slice(row.start,row.end);
        showLines(row.node,text,completeFence(text));
      }
      if(row===active?.block&&active.field){
        active.macFence?.();
        resize(active.field);
      }
    }
  }
  codePreferences.changed=refreshLines;
  function toolbar(node,b,text){
    if(b.literal)return;
    const info=completeFence(text);
    const previous=node.querySelector(':scope > .fence-tools');
    if(!info){previous?.remove();showLines(node,text,null);return}
    const {language}=info;
    if(previous?.dataset.name===language){showLines(node,text,info);return}
    previous?.remove();
    const bar=document.createElement('div');
    bar.className='fence-tools';
    bar.dataset.name=language;
    bar.setAttribute('role','group');
    bar.setAttribute('aria-label','代码块选项');
    bar.onclick=e=>e.stopPropagation();
    const select=document.createElement('select');
    select.setAttribute('aria-label','代码语言');
    select.className='fence-language';
    select.disabled=state.readOnly;
    const options=languages.some(([value])=>value===language)?languages:[[language,language],...languages];
    for(const [value,label] of options)select.add(new Option(label,value));
    select.value=language;
    select.title='代码语言 · '+(language||'纯文本');
    const rename=control('fence-rename','自定义');
    rename.title='直接输入语言名称';
    rename.setAttribute('aria-label',rename.title);
    rename.disabled=state.readOnly;
    const lines=control('fence-lines','行号');
    lines.title='切换全部代码块的行号';
    lines.onmousedown=e=>e.preventDefault();
    lines.onclick=toggleLines;
    const copy=control('fence-copy','复制');
    copy.title='复制纯代码，不含围栏';
    copy.setAttribute('aria-label',copy.title);
    copy.onmousedown=e=>e.preventDefault();
    copy.onclick=()=>{
      if(composing||!bar.isConnected||node!==b.node)return;
      const source=active?.block===b&&active.field?active.field.value:state.text.slice(b.start,b.end);
      const current=completeFence(source);
      if(!current)return;
      const code=source.slice(current.body,current.bodyEnd);
      if(!code)return notify('代码块为空');
      // The literal-text path sets only text/plain and never parses markup.
      copyAs('markdown',code);
    };
    const settings=control('fence-settings','设置');
    settings.title='代码块设置';
    settings.setAttribute('aria-label',settings.title);
    settings.onmousedown=e=>e.preventDefault();
    settings.onclick=codePreferences.open;
    const auto=control('fence-auto','自动缩进');
    auto.title='根据括号重排选中行，没有选区时重排整个代码块 (Alt+Shift+F)';
    auto.setAttribute('aria-keyshortcuts','Alt+Shift+F');
    auto.disabled=state.readOnly;
    auto.onmousedown=e=>e.preventDefault();
    auto.onclick=()=>editCodeBlock(b,'autoIndent');
    if(/^(rust|rs|javascript|js|mjs|cjs|typescript|ts|json|go|golang|c|h|cpp|c\+\+|cxx|hpp|css|java|kotlin|kt|swift|csharp|cs|c#)$/i.test(language))bar.append(auto);
    bar.append(copy,lines,select,rename,settings);
    node.append(bar);
    showLines(node,text,info);
    let form,route;
    function close(){
      form?.remove();form=null;
      select.hidden=rename.hidden=false;
      const target=route&&active?.block===b&&active.field;
      route=null;
      (target||select).focus({preventScroll:true});
    }
    function commit(value){
      if(state.raw||state.readOnly||pageBusy||composing||!bar.isConnected||node!==b.node){
        select.value=language;
        return;
      }
      const field=active?.block===b&&active.field;
      const {start,end}=b;
      const source=state.text.slice(start,end);
      if(completeFence(source)?.language!==language)return;
      if(route&&value===language){close();return true}
      try{
        const edit=call({op:'fenceEdit',action:'language',text:source,value,
          start:field?field.selectionStart:0,end:field?field.selectionEnd:0});
        codePreferences.remember(value);
        if(edit.text===source){close();return true}
        if(field){
          if(desktop&&window.__rillMac===true){
            const direction=field.selectionDirection;
            editCommands.record([start+field.selectionStart,start+field.selectionEnd,direction],
              [start+edit.start,start+edit.end,direction],()=>replaceActive(edit.text));
            draw(start+edit.start,start+edit.end,{still:true});
            active?.field?.setSelectionRange(edit.start,edit.end,direction);
            return true;
          }
          replaceActive(edit.text);
          draw(start+edit.start,start+edit.end,{still:true});
        }else{
          replaceRange(start,end,edit.text);
          draw();
          blocks.find(row=>row.start===start)?.node.querySelector('.fence-language')?.focus({preventScroll:true});
        }
      }catch(error){
        select.value=language;
        notify(error.message);
        form?.querySelector('input')?.focus({preventScroll:true});
      }
    }
    select.onchange=()=>commit(select.value);
    rename.onclick=()=>editLanguage();
    bar.editLanguage=editLanguage;
    function editLanguage(navigate,fromBelow){
      if(state.readOnly||pageBusy)return;
      if(form)close();
      route=navigate;
      select.hidden=rename.hidden=true;
      form=document.createElement('div');
      form.className='fence-custom';
      const name=document.createElement('input');
      name.type='text';
      name.value=language;
      name.placeholder='语言名称';
      name.setAttribute('aria-label','语言名称');
      name.spellcheck=false;
      name.autocapitalize='off';
      const done=control('fence-apply','确定'),cancel=control('fence-cancel','取消');
      done.onclick=()=>commit(name.value.trim());
      cancel.onclick=close;
      form.onkeydown=e=>{
        e.stopPropagation();
        if(e.isComposing||e.keyCode===229)return;
        if(route&&e.target===name&&!e.altKey&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey&&
           (e.key==='ArrowUp'||e.key==='ArrowDown')){
          e.preventDefault();
          const move=route;
          if(commit(name.value.trim()))move(e.key==='ArrowUp');
          return;
        }
        if(e.key==='Enter'&&e.target===name){e.preventDefault();done.click()}
        if(e.key==='Escape'){e.preventDefault();close()}
      };
      form.onbeforeinput=e=>e.stopPropagation();
      form.append(name,done,cancel);
      bar.append(form);
      name.focus({preventScroll:true});
      if(fromBelow)name.setSelectionRange(0,0);
      else name.select();
      if(route)name.scrollIntoView({block:'nearest'});
    }
  }
  hooks.mount.push((node,b)=>{
    if(b.kind==='code')toolbar(node,b,state.text.slice(b.start,b.end));
  });
  hooks.update.push(field=>{
    delete active.insertedLanguage;
    if(active.block.kind==='code')toolbar(active.node,active.block,field.value);
  });
})();
