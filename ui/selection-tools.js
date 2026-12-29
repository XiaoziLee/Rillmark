// Keep native selection for copy and speech. Convert to Markdown coordinates
// only when the user invokes an operation on the selected run.
hooks.start.push(()=>{
  const bar=document.createElement('nav');
  bar.id='selection-tools';bar.hidden=true;
  bar.setAttribute('aria-label','选中文字的格式');
  document.body.append(bar);
  let frame=0,drag=false,selected;
  function hide(){bar.hidden=true;selected=null;copies.hidden=true;show.setAttribute('aria-expanded','false')}
  function displayed(){
    const s=getSelection();
    if(!s.rangeCount||s.isCollapsed)return;
    const range=s.getRangeAt(0),a=range.startContainer,z=range.endContainer;
    if(!paper.contains(a)||!paper.contains(z))return;
    const block=blocks.find(b=>b.node?.contains(a)&&b.node.contains(z));
    if(!block||block.node===active?.node||!['paragraph','heading','list','quote'].includes(block.kind))return;
    const unsafe='.doc-toc,math,.image-missing,pre,.footnote-ref,button';
    if(a.parentElement.closest(unsafe)||z.parentElement.closest(unsafe))return;
    function edge(node,offset,first){
      // WebKit can report the end of the preceding text node when a
      // drag starts exactly on a bold word. Resolve the included node
      // before mapping, or the range would begin before its ** marker.
      if(desktop&&window.__rillMac===true&&node.nodeType===3&&offset===(first?node.length:0)){
        const walker=document.createTreeWalker(block.node,NodeFilter.SHOW_TEXT);
        walker.currentNode=node;
        const adjacent=first?walker.nextNode():walker.previousNode();
        if(!adjacent||adjacent.parentElement.closest(unsafe))return;
        return sourceOffset(block,adjacent,first?0:adjacent.length);
      }
      return sourceOffset(block,node,offset);
    }
    const start=edge(a,range.startOffset,true),end=edge(z,range.endOffset,false);
    if(start==null||end==null||end<=start||state.text.slice(start,end)!==range.toString())return;
    return {start,end,box:range.getBoundingClientRect(),block};
  }
  if(desktop&&window.__rillMac===true){
    // A DOM selection in a reader block has no input target. Transfer an
    // exact, single-block selection on mouseup, before the next keystroke.
    // Leave ambiguous ranges, streamed selections and read-only copy alone.
    paper.addEventListener('mouseup',event=>{
      if(event.button!==0||event.defaultPrevented||pageBusy||state.raw||state.readOnly||
          composing||switching||streamSelection.current||event.target.closest('textarea,input,button'))return;
      const pick=displayed();
      if(!pick||!pick.block.node.contains(event.target))return;
      const selection=getSelection(),range=selection.getRangeAt(0);
      const backwards=selection.anchorNode===range.endContainer&&selection.anchorOffset===range.endOffset;
      const {start,end}=pick;
      selection.removeAllRanges();
      draw(start,end,{still:true,keepRange:true});
      const field=active?.field;
      if(!field||active.start+field.selectionStart!==start||active.start+field.selectionEnd!==end)return;
      field.setSelectionRange(start-active.start,end-active.start,backwards?'backward':'forward');
      markCaret();
    });
  }
  function editing(){
    const field=active?.field;
    if(!field||active.inlineEquation||document.activeElement!==field||['math','code','metadata','html'].includes(active.block.kind))return;
    const [a,b]=selection();
    if(a===b)return;
    const box=field.getBoundingClientRect();
    const start=active.start+a,end=active.start+b;
    if(field.value.length>32000)return {start,end,box,field};
    const fake=document.createElement('div'),style=getComputedStyle(field);
    Object.assign(fake.style,{position:'fixed',visibility:'hidden',pointerEvents:'none',
      top:(box.top-field.scrollTop)+'px',left:(box.left-field.scrollLeft)+'px',width:box.width+'px',
      whiteSpace:'pre-wrap',overflowWrap:'anywhere',font:style.font,lineHeight:style.lineHeight,
      letterSpacing:style.letterSpacing,tabSize:style.tabSize,padding:style.padding});
    const token=document.createElement('span');
    token.textContent=field.value.slice(a,b);
    fake.append(field.value.slice(0,a),token,field.value.slice(b));
    document.body.append(fake);
    const rect=token.getBoundingClientRect();
    fake.remove();
    return {start,end,box:rect,field};
  }
  function refresh(){
    frame=0;
    if(bar.contains(document.activeElement))return;
    if(!enabled||pageBusy||state.readOnly||composing||drag||switching||
       document.querySelector('dialog[open],#find-panel,#page-search,#view-panel'))return hide();
    const pick=editing()??displayed();
    if(!pick)return hide();
    const view=scrollPane.getBoundingClientRect(),box=pick.box;
    if(box.bottom<view.top||box.top>view.bottom||!box.height)return hide();
    selected=pick;bar.hidden=false;
    const width=bar.offsetWidth,h=bar.offsetHeight;
    const y=box.top>view.top+h+10?box.top-h-8:Math.min(view.bottom-h-6,box.bottom+8);
    bar.style.left=Math.max(6,Math.min(innerWidth-6-width,(box.left+box.right-width)/2))+'px';
    bar.style.top=Math.max(view.top+2,y)+'px';
  }
  function schedule(){if(!frame)frame=requestAnimationFrame(refresh)}
  function command(action){
    const target=selected;
    hide();
    if(!target||composing||pageBusy||state.readOnly)return;
    const {block,start,end,field}=target;
    if(field){
      if(active?.field!==field||active.start+field.selectionStart!==start||active.start+field.selectionEnd!==end)return;
    }else{
      if(!block?.node.isConnected||!blocks.includes(block))return;
      getSelection().removeAllRanges();
      draw(start,end,{still:true});
    }
    if(active?.field){
      if(action==='clear-format')clearInlineFormat();else format(action);
    }
  }
  for(const [action,label,name] of [
    ['bold','B','加粗'],['italic','I','斜体'],['underline','U','下划线'],['strike','S','删除线'],
    ['mark','亮','高亮'],['code','< >','行内代码'],['link','链接','插入链接'],['clear-format','清','清除行内格式']
  ]){
    const item=button('#selection-tools',label,name,()=>command(action));
    item.dataset.format=action;
    item.setAttribute('aria-label',name);
  }
  button('#selection-tools','读','朗读选区',()=>{
    const target=selected;
    hide();
    if(target)localSpeech.open(state.text.slice(target.start,target.end));
  },'read-selection').setAttribute('aria-label','朗读选区');
  button('#selection-tools','搜','在网上搜索选中文字',()=>{
    const target=selected;
    hide();
    if(target)webSearch.search(state.text.slice(target.start,target.end));
  },'search-selection').setAttribute('aria-label','在网上搜索选中文字');
  const copies=document.createElement('div');
  copies.id='selection-copies';copies.hidden=true;
  const show=button('#selection-tools','复制 ▾','复制为其他格式',()=>{
    copies.hidden=!copies.hidden;
    show.setAttribute('aria-expanded',String(!copies.hidden));
    if(!copies.hidden){
      const box=bar.getBoundingClientRect();
      copies.style.top=(box.bottom+copies.offsetHeight+4<innerHeight?box.bottom+3:box.top-copies.offsetHeight-3)+'px';
      copies.style.left=Math.max(6,box.right-copies.offsetWidth)+'px';
    }
  });
  show.setAttribute('aria-expanded','false');
  bar.append(copies);
  for(const [key,text] of [['markdown','Markdown 源码'],['plain','纯文本'],['html','HTML 代码'],['both','带格式文本'],['unstyled','无主题富文本']]){
    const item=button('#selection-copies',text,'复制为'+text,()=>{
      const target=selected;
      if(!target)return;
      const data=state.text.slice(target.start,target.end);
      copyAs(key,data);
      hide();
    });
    item.dataset.copy=key;
  }
  bar.addEventListener('keydown',e=>{
    if(e.key==='Escape'){
      const field=active?.field;
      hide();field?.focus({preventScroll:true});e.preventDefault();e.stopPropagation();
    }
  });
  // Leave the previous line visible during ordinary Mac selections.
  // A deliberate choice in Editor preferences always wins.
  let enabled=!(desktop&&window.__rillMac===true);
  try{
    const saved=localStorage.getItem('rillmark.selection');
    if(saved==='0'||saved==='1')enabled=saved==='1';
  }catch{}
  window.addSelectionToggle=panel=>{
    const toggle=document.createElement('button');
    toggle.id='show-selection';toggle.textContent='选区工具栏';
    toggle.setAttribute('aria-pressed',String(enabled));
    toggle.onclick=()=>{
      enabled=!enabled;toggle.setAttribute('aria-pressed',String(enabled));
      try{localStorage.setItem('rillmark.selection',enabled?'1':'0')}catch{}
      schedule();
    };
    panel.append(toggle);
  };
  document.addEventListener('selectionchange',schedule);
  document.addEventListener('pointerdown',e=>{
    if(bar.contains(e.target))return;
    drag=true;hide();
  },true);
  for(const event of ['pointerup','pointercancel'])document.addEventListener(event,()=>{drag=false;schedule()},true);
  for(const event of ['focusin','keyup','input','compositionend'])document.addEventListener(event,schedule);
  for(const event of ['scroll','resize'])window.addEventListener(event,schedule,true);
  paper.addEventListener('compositionstart',hide);
  resetHooks.push(hide);
  hooks.status.push(schedule);
});
