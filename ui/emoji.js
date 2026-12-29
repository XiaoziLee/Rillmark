// Both the read view and active paragraph use the parser's source ranges.
function emojiLocations(text){
  if(state.raw||!syntaxFeatures.emoji||text.length>65536||!/:[a-z0-9_+-]{1,48}:/.test(text))return [];
  return call({op:'emojiLocations',text,inline:state.inline});
}
// Pointer positions refer to the displayed string. Convert only the block
// being clicked and snap any point inside a combined glyph to a token edge.
function emojiProjection(text){
  const locations=emojiLocations(text);
  if(!locations.length)return null;
  const pieces=[];
  let last=0;
  for(const [from,to,glyph] of locations){
    pieces.push(text.slice(last,from),glyph);
    last=to;
  }
  pieces.push(text.slice(last));
  return {text:pieces.join(''),display(at){
    let delta=0;
    for(const [from,to,glyph] of locations){
      if(at<=from)break;
      if(at<to)return from+delta+((at-from)*2<to-from?0:glyph.length);
      delta+=glyph.length-(to-from);
    }
    return at+delta;
  },source(at){
    for(const [from,to,glyph] of locations){
      if(at<=from)return at;
      if(at<from+glyph.length)return (at-from)*2<glyph.length?from:to;
      at+=to-from-glyph.length;
    }
    return at;
  }};
}

// Suggestions are transient. The undoable edit inserts the original spelling,
// never a platform-specific glyph, and touches only the current source range.
(()=>{
  let menu=null;
  function eligible(field){
    return active?.field===field&&field?.isConnected&&document.activeElement===field&&
      !state.raw&&!state.readOnly&&!pageBusy&&!switching&&!composing&&!active.inlineEquation&&
      !active.mathUI&&syntaxFeatures.emojiCompletion&&field.selectionStart===field.selectionEnd&&
      !['math','code','metadata','html','reference'].includes(active.block?.kind);
  }
  function current(){
    return menu&&eligible(menu.field)&&menu.field.selectionStart===menu.caret&&menu.field.value===menu.text;
  }
  function close(){
    if(!menu)return;
    const {list,field}=menu;
    menu=null;
    list.remove();
    if(field.getAttribute('aria-controls')===list.id){
      for(const key of ['aria-controls','aria-activedescendant','aria-autocomplete'])field.removeAttribute(key);
    }
  }
  function accept(index){
    const valid=current(),chosen=menu;
    close();
    if(!valid)return;
    const {field,items,from,caret,text}=chosen;
    const token=':'+items[index][0]+':';
    // Reuse a closing colon when completing between two existing delimiters,
    // but leave the leading colon of a following alias untouched.
    const suffix=text.slice(caret,caret+51);
    const to=caret+(suffix.startsWith(':')&&!/^:[a-z0-9_+-]{1,48}:/.test(suffix)?1:0);
    const base=active.start,after=from+token.length;
    editCommands.record([base+caret,base+caret,'none'],[base+after,base+after,'none'],()=>{
      field.setRangeText(token,from,to,'end');
      syncField(false);
    });
    showCaret();
    paintLiveField(field);
  }
  function select(index){
    const {list,items,field}=menu;
    menu.index=(index+items.length)%items.length;
    Array.from(list.children).forEach((option,i)=>option.setAttribute('aria-selected',String(i===menu.index)));
    const option=list.children[menu.index];
    field.setAttribute('aria-activedescendant',option.id);
    if(option.offsetTop<list.scrollTop)list.scrollTop=option.offsetTop;
    else if(option.offsetTop+option.offsetHeight>list.scrollTop+list.clientHeight)
      list.scrollTop=option.offsetTop+option.offsetHeight-list.clientHeight;
  }
  function place(){
    const {field,list,caret,text}=menu;
    const style=getComputedStyle(field),rect=field.getBoundingClientRect();
    const probe=document.createElement('div'),mark=document.createElement('span');
    Object.assign(probe.style,{position:'fixed',top:0,left:0,visibility:'hidden',pointerEvents:'none',
      width:field.clientWidth+'px',whiteSpace:'pre-wrap',overflowWrap:'anywhere',font:style.font,
      lineHeight:style.lineHeight,padding:style.padding,tabSize:style.tabSize,letterSpacing:style.letterSpacing});
    mark.textContent='\u200b';
    probe.append(text.slice(0,caret),mark,text.slice(caret));
    document.body.append(probe);
    const x=rect.left+mark.offsetLeft-field.scrollLeft;
    const y=rect.top+mark.offsetTop-field.scrollTop;
    const bottom=y+mark.offsetHeight+5;
    probe.remove();
    const frame=scrollPane.getBoundingClientRect();
    const above=y-frame.top-12,below=frame.bottom-bottom-8;
    if(Math.max(above,below)<46||y>frame.bottom||bottom<frame.top){close();return}
    const up=below<Math.min(280,list.offsetHeight)&&above>below;
    list.style.maxHeight=Math.min(280,up?above:below)+'px';
    list.style.left=Math.max(6,Math.min(innerWidth-list.offsetWidth-6,x-16))+'px';
    list.style.top=(up?y-5-list.offsetHeight:bottom)+'px';
  }
  paper.addEventListener('input',e=>{
    close();
    const field=e.target;
    if(e.isComposing||!eligible(field)||field.value.length>32768||
       (e.inputType&&!['insertText','deleteContentBackward','deleteContentForward'].includes(e.inputType)))return;
    const text=field.value,caret=field.selectionStart;
    const match=/:([a-z0-9_+-]{1,48})$/.exec(text.slice(Math.max(0,caret-49),caret));
    if(!match||/^[a-z0-9_\/\\@]/i.test(text.slice(caret,caret+1)))return;
    const items=call({op:'emoji',text:text.slice(0,caret)});
    if(!items.length)return;
    const list=document.createElement('div');
    list.id='emoji-list';
    list.setAttribute('role','listbox');
    list.setAttribute('aria-label','表情补全');
    menu={list,items,field,text,caret,from:caret-match[0].length,index:0};
    items.forEach(([name,glyph],i)=>{
      const option=document.createElement('button'),icon=document.createElement('span'),label=document.createElement('span');
      option.type='button';
      option.tabIndex=-1;
      option.setAttribute('role','option');
      option.id='emoji-choice-'+i;
      option.title=label.textContent=':'+name+':';
      icon.textContent=glyph;
      option.append(icon,label);
      option.onmousedown=e=>e.preventDefault();
      option.onclick=()=>{if(menu?.list===list)accept(i)};
      list.append(option);
    });
    field.setAttribute('aria-autocomplete','list');
    field.setAttribute('aria-controls',list.id);
    document.body.append(list);
    select(0);
    place();
  });
  hooks.key.unshift((event,key,mod)=>{
    if(!menu)return false;
    if(!current()||event.target!==menu.field||mod||event.altKey||event.shiftKey){close();return false}
    if(key==='escape')close();
    else if(key==='arrowup'||key==='arrowdown')select(menu.index+(key==='arrowup'?-1:1));
    else if(key==='enter'||key==='tab')accept(menu.index);
    else {close();return false}
    event.preventDefault();
    return true;
  });
  const dismiss=()=>{if(menu&&!current())close()};
  hooks.status.push(dismiss);
  hooks.start.push(()=>resetHooks.push(close));
  document.addEventListener('selectionchange',dismiss);
  document.addEventListener('pointerdown',e=>{if(menu&&!menu.list.contains(e.target))close()},true);
  paper.addEventListener('compositionstart',close,true);
  paper.addEventListener('focusout',close);
  scrollPane.addEventListener('scroll',()=>{if(menu&&current())place();else close()},{passive:true});
  window.addEventListener('resize',close);
  window.addEventListener('blur',close);
})();
