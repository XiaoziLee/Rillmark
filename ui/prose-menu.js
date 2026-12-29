// The native editor still handles spelling, services and its own shortcuts.
// Shift + right click or a spell-checked field leaves the system menu intact.
hooks.start.push(()=>{
  let dispose;
  function choose(event){
    const target=event.target;
    if(!paper.contains(target)||target.closest('dialog,.grid-editor,.doc-toc,button,select,input,.figure,math,pre,img,.image-missing'))return;
    const block=blocks.find(b=>b.node?.contains(target));
    if(!block||!['paragraph','heading','quote','list'].includes(block.kind))return;
    if(active?.block===block){
      const field=active.field;
      if(!field||field.spellcheck&&event.type==='contextmenu'||active.inlineEquation)return;
      return {block,field,start:active.start+field.selectionStart,end:active.start+field.selectionEnd,
        direction:field.selectionDirection};
    }
    const sel=getSelection();
    if(sel.rangeCount&&!sel.isCollapsed){
      const r=sel.getRangeAt(0);
      if(!block.node.contains(r.startContainer)||!block.node.contains(r.endContainer))return;
      const start=sourceOffset(block,r.startContainer,r.startOffset);
      const end=sourceOffset(block,r.endContainer,r.endOffset);
      if(start==null||end==null||end<=start)return;
      return {block,start,end};
    }
    const at=event.type==='contextmenu'?pointerOffset(event,block):block.start;
    if(at==null)return;
    return {block,start:at,end:at};
  }
  function show(e){
    if(e.defaultPrevented||pageBusy||composing||switching||state.raw||streamSelection.current||
       document.querySelector('dialog[open]')||e.type==='contextmenu'&&e.shiftKey)return;
    const target=choose(e);
    if(!target)return;
    e.preventDefault();e.stopPropagation();
    const {block,start,end,field,direction}=target;
    const owner=fileInfo,snapshot=state.text,selected=end>start,readOnly=state.readOnly;
    const data=snapshot.slice(start,end),rect=block.node.getBoundingClientRect();
    const x=e.type==='contextmenu'?e.clientX:rect.left+10;
    const y=e.type==='contextmenu'?e.clientY:Math.max(16,rect.top+24);
    const menu=document.createElement('dialog');
    menu.id='prose-menu';menu.setAttribute('aria-label','正文操作');
    const current=()=>owner===fileInfo&&snapshot===state.text&&readOnly===state.readOnly&&
      !switching&&!composing&&!pageBusy&&!state.raw&&block.node.isConnected&&blocks.includes(block);
    function close(){
      if(!menu.open)return;
      dispose=null;
      menu.close();menu.remove();
      if(current()&&field?.isConnected){
        field.focus({preventScroll:true});
        field.setSelectionRange(start-block.start,end-block.start,direction);
      }
    }
    function edit(run){
      if(readOnly||!current())return;
      if(!field){
        getSelection().removeAllRanges();
        draw(start,end,{still:true});
      }
      if(active?.field)run();
    }
    function row(label){
      const group=document.createElement('div');
      group.setAttribute('role','group');group.setAttribute('aria-label',label);menu.append(group);
      return (id,text,run,disabled=false)=>{
        const item=document.createElement('button');
        item.textContent=text;item.dataset.action=id;item.disabled=disabled;
        item.onclick=()=>{
          if(!menu.open)return;
          const valid=current();
          close();if(valid)run();
        };
        group.append(item);
      };
    }
    const first=row('选区');
    first('copy','复制',()=>copyAs('both',data),!selected);
    first('cut','剪切',()=>edit(()=>{if(!document.execCommand('cut'))notify('请用系统剪切快捷键')}),!selected||readOnly);
    first('speech','朗读…',()=>localSpeech.open(data),!selected);
    if(typeof macDictionary!=='undefined'&&macDictionary.available())
      first('lookup-definition','查询本地释义…',()=>macDictionary.open(data),!selected);
    first('search','网上搜索…',()=>webSearch.search(data),!selected||data.length>768);
    const copying=row('复制为');
    for(const [id,label] of [['markdown','Markdown'],['plain','纯文本'],['html','HTML 代码'],['unstyled','无主题富文本']]){
      copying('copy-'+id,label,()=>copyAs(id,data),!selected);
    }
    const inline=row('行内格式');
    for(const [id,label] of [['bold','加粗'],['italic','斜体'],['underline','下划线'],['strike','删除线'],['mark','高亮'],
      ['code','行内代码'],['link','链接'],['inlineMath','行内公式'],['sup','上标'],['sub','下标'],['comment','注释']]){
      inline(id,label,()=>edit(()=>format(id)),readOnly);
    }
    inline('clear-format','清除行内格式',()=>edit(clearInlineFormat),readOnly);
    const paragraph=row('段落格式');
    for(let i=0;i<=6;i++)paragraph('h'+i,i?'H'+i:'正文',()=>edit(()=>applyHeading(i)),readOnly);
    for(const [id,label] of Object.entries(paragraphKinds)){
      if(id!=='toggleTasks')paragraph(id,label,()=>edit(()=>applyParagraph(id)),readOnly);
    }
    const other=row('更多');
    other('reference-link','引用链接与定义…',()=>edit(insertReference),readOnly);
    other('footnote','插入脚注…',()=>edit(insertFootnote),readOnly);
    other('edit-range','按范围编辑…',()=>edit(()=>editCommands.open()),readOnly);
    other('cancel','关闭菜单',()=>{});
    menu.onpointerdown=event=>{if(event.target===menu){event.preventDefault();close()}};
    menu.oncancel=event=>{event.preventDefault();close()};
    menu.onkeydown=event=>{
      event.stopPropagation();
      if(!['ArrowDown','ArrowUp','ArrowRight','ArrowLeft','Home','End'].includes(event.key))return;
      event.preventDefault();
      const buttons=Array.from(menu.querySelectorAll('button:enabled'));
      const i=buttons.indexOf(document.activeElement),n=buttons.length;
      const step=['ArrowRight','ArrowDown'].includes(event.key)?1:-1;
      buttons[event.key==='Home'?0:event.key==='End'?n-1:(i+step+n)%n].focus({preventScroll:true});
      document.activeElement.scrollIntoView({block:'nearest'});
    };
    document.body.append(menu);menu.showModal();dispose=close;
    menu.style.left=Math.max(6,Math.min(x,innerWidth-menu.offsetWidth-6))+'px';
    menu.style.top=Math.max(6,Math.min(y,innerHeight-menu.offsetHeight-6))+'px';
  }
  paper.addEventListener('contextmenu',show);
  paper.addEventListener('keydown',e=>{
    if(e.key==='ContextMenu'||e.key==='F10'&&e.shiftKey)show(e);
  });
  resetHooks.push(()=>dispose?.());
  pageChanged.push(()=>dispose?.());
});
