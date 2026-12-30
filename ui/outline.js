// Navigation uses the parser's UTF-16 positions, so identical names are safe.
let sidebarOutline;
hooks.start.push(() => {
  const trigger = button('header nav:last-child', '大纲', '显示文档大纲', toggle, 'outline');
  $('#source').before(trigger);
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-expanded', 'false');
  const panel = document.createElement('div');
  panel.id = 'outline-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', '文档大纲');
  const search = document.createElement('input');
  search.type = 'search';
  search.placeholder = '筛选标题';
  search.setAttribute('aria-label', search.placeholder);
  search.autocomplete = 'off';
  search.spellcheck = false;
  const tools = document.createElement('nav');
  tools.className = 'outline-controls';
  tools.setAttribute('aria-label','大纲显示方式');
  const list = document.createElement('div');
  list.className = 'outline-list';
  const empty = document.createElement('div');
  empty.className = 'outline-empty';
  empty.setAttribute('role', 'status');
  if(macSidebar.enabled){
    const title=document.createElement('div');
    title.className='mac-outline-title';
    title.textContent='大纲';
    const dismiss=document.createElement('button');
    dismiss.type='button';dismiss.title='关闭大纲 (Esc)';
    dismiss.setAttribute('aria-label','关闭大纲');
    dismiss.innerHTML='<svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M3 3l8 8M3 11l8-8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
    dismiss.onclick=()=>close(true);
    title.append(dismiss);
    panel.append(title);
  }
  panel.append(search,tools,list,empty);
  let sidebar, previous, unsubscribe, snapshot, position, first = 0, flat = false;
  let tree = outlineTree(), visible = [], current, selected;
  let pinned=false,follow=true,frame=0,refreshTimer,priorText,locating=false,jumping=false;
  const chunk = 160;
  const pager = document.createElement('div');
  pager.className = 'outline-paging';

  function tool(id,label,title,action) {
    const item=document.createElement('button');
    item.type='button';
    item.id='outline-'+id;
    item.textContent=label;
    item.title=title;
    item.onclick=action;
    tools.append(item);
    return item;
  }
  try { flat=localStorage.getItem('rillmark.outline.flat')==='true'; } catch {}
  const layout=tool('flat','扁平','隐藏标题缩进并展开所有层级',()=>{
    flat=!flat;
    try { localStorage.setItem('rillmark.outline.flat',String(flat)); }
    catch { notify('大纲视图设置仅本次有效'); }
    filter();
  });
  const collapse=tool('collapse','折叠','折叠所有子标题',()=>{tree.all(true);filter()});
  const expand=tool('expand','展开','展开所有子标题',()=>{tree.all(false);filter()});
  try { follow=localStorage.getItem('rillmark.outline.follow')!=='false'; } catch {}
  const pin=tool('pin','固定','固定在文稿旁，编辑和跳转时保留大纲',()=>{
    dock(!pinned);
    if(pinned&&follow)reveal();
  });
  const tracking=tool('follow','跟随','自动滚动大纲以显示当前章节',()=>{
    follow=!follow;
    tracking.setAttribute('aria-pressed',String(follow));
    try { localStorage.setItem('rillmark.outline.follow',String(follow)); } catch {}
    if(follow)reveal();
  });
  tool('locate','定位','清除筛选并居中显示当前位置对应的标题',()=>{
    locating=true;
    if(search.value){search.value='';filter()}
    reveal();
  });
  pin.setAttribute('aria-pressed','false');
  tracking.setAttribute('aria-pressed',String(follow));
  function dock(on){
    if(on===pinned)return;
    const align=macSidebar.beforeLayout();
    pinned=on;
    pin.setAttribute('aria-pressed',String(on));
    panel.classList.toggle('docked',on&&!sidebar);
    document.body.classList.toggle('outline-pinned',on&&!sidebar);
    if(active?.field?.isConnected)resize(active.field);
    flow.remeasure();
    align?.();
  }

  function step(name,amount){
    const control=document.createElement('button');
    control.type='button';
    control.textContent=name;
    control.onclick=()=>{
      first=Math.max(0,first+amount);
      render();
      list.scrollTop=0;
      search.focus({preventScroll:true});
    };
    return control;
  }
  const prev=step('上一组',-chunk),next=step('下一组',chunk);
  const tally=document.createElement('span');
  pager.append(prev,tally,next);

  function mark(){
    current=tree.at(position);
    selected=current;
    if(!flat&&!search.value.trim()){
      for(let p=current?.parent;p;p=p.parent)if(tree.isFolded(p))selected=p;
    }
    const next=selected&&list.children[visible.indexOf(selected)-first]?.titleButton;
    const old=list.querySelector('[aria-current]');
    if(old!==next){
      old?.removeAttribute('aria-current');
      next?.setAttribute('aria-current','location');
    }
  }
  function reveal(){
    if(!snapshot||!panel.isConnected||list.inert)return;
    // Don't chase the last heading in each incremental batch when the
    // actual reading position is still ahead of the scanner.
    if(!snapshot.done&&!snapshot.error&&snapshot.next<=(state.large?position.page:position.offset))return;
    const manual=locating;
    locating=false;
    if(!current){
      if(manual)notify('当前位置还没有章节标题');
      return;
    }
    if(manual&&selected!==current){
      for(let p=current.parent;p;p=p.parent)tree.fold(p,false);
      visible=tree.view('',flat);render();
    }
    const index=visible.indexOf(selected);
    if(index<0)return;
    if(index<first||index>=first+chunk){
      first=Math.floor(index/chunk)*chunk;render();
    }
    const row=list.children[index-first];
    const box=row.getBoundingClientRect(),area=list.getBoundingClientRect();
    if(manual)list.scrollTop+=box.top-area.top+(box.height-area.height)/2;
    else if(box.top<area.top)list.scrollTop+=box.top-area.top;
    else if(box.bottom>area.bottom)list.scrollTop+=box.bottom-area.bottom;
  }

  function toggleEntry(entry,close){
    tree.fold(entry,close);
    update();
  }
  function newRow(){
    const item=document.createElement('div');
    item.className='outline-row';
    const toggle=item.toggleButton=document.createElement('button');
    toggle.type='button';toggle.className='outline-fold';
    toggle.onclick=()=>toggleEntry(item.entry,!tree.isFolded(item.entry));
    const title=item.titleButton=document.createElement('button');
    title.type='button';title.className='outline-title';
    title.onclick=()=>void jump(item.entry.row);
    item.append(toggle,title);
    list.append(item);
    return item;
  }
  function render(){
    if(first>=visible.length)first=0;
    const slice=visible.slice(first,first+chunk),query=search.value.trim();
    const simple=flat||!!query||!!snapshot.filter;
    layout.setAttribute('aria-pressed',String(flat));
    collapse.disabled=expand.disabled=simple||!visible.some(entry=>entry.branch);
    list.classList.toggle('flat',simple);
    // Keep the focused button and scroll position when a scan batch arrives.
    slice.forEach((entry,index)=>{
      const item=list.children[index]??newRow();
      const {titleButton:title,toggleButton:toggle}=item,{row}=entry;
      if(item.entry!==entry){
        item.entry=entry;
        item.style.setProperty('--indent',entry.depth);
        title.dataset.level=row.level;
        sectionNumbers.stamp(title,row.number);
        title.title=title.textContent=row.title;
      }
      toggle.hidden=simple||!entry.branch;
      if(!toggle.hidden){
        const folded=tree.isFolded(entry);
        toggle.setAttribute('aria-expanded',String(!folded));
        toggle.setAttribute('aria-label',(folded?'展开':'折叠')+'「'+row.title+'」');
      }
    });
    while(list.children.length>slice.length)list.lastElementChild.remove();
    mark();
    if(visible.length>chunk){
      if(!pager.isConnected)empty.before(pager);
      prev.disabled=first===0;
      next.disabled=first+chunk>=visible.length;
      tally.textContent=(first+1)+'–'+(first+slice.length)+' / '+visible.length;
    }else pager.remove();
    empty.textContent=snapshot.error||(snapshot.limited?'标题较多，请输入更精确的关键词继续查找'
      :!snapshot.done?'正在扫描标题 · '+Math.floor(snapshot.next*100/Math.max(1,snapshot.total))+'%'
      :!visible.length?query?'没有匹配的标题':'文档中还没有标题':'');
    empty.hidden=!empty.textContent;
  }
  function update(){
    if(!snapshot||!panel.isConnected)return;
    const query=headingIndex.normalize(search.value);
    if((snapshot.filter||snapshot.limited)&&snapshot.filter!==query){
      headingIndex.narrow(query);
      return;
    }
    tree.sync(snapshot.rows);
    visible=tree.view(query,flat);
    render();
  }
  function filter(){
    first=0;list.scrollTop=0;
    update();
  }
  search.addEventListener('input',()=>{
    filter();
    if(!search.value.trim()&&follow)reveal();
  });
  panel.addEventListener('keydown',event=>{
    if(event.isComposing||event.keyCode===229||event.metaKey||event.ctrlKey||event.altKey)return;
    if(event.key==='Enter'&&event.target===search){
      event.preventDefault();list.querySelector('.outline-title')?.click();return;
    }
    const owner=event.target.closest('.outline-row');
    if(owner&&!flat&&!search.value.trim()&&['ArrowLeft','ArrowRight'].includes(event.key)){
      event.preventDefault();
      const entry=owner.entry,left=event.key==='ArrowLeft';
      if(entry.branch&&tree.isFolded(entry)!==left)toggleEntry(entry,left);
      else{
        const target=left?entry.parent:entry.branch?visible[visible.indexOf(entry)+1]:null;
        const index=target?visible.indexOf(target):-1;
        if(index>=0){
          first=Math.floor(index/chunk)*chunk;render();
          list.children[index-first].titleButton.focus();
        }
      }
      return;
    }
    if(event.key!=='ArrowUp'&&event.key!=='ArrowDown')return;
    event.preventDefault();
    const items=[search,...list.querySelectorAll('.outline-title')];
    const next=items.indexOf(owner?.titleButton??event.target)+(event.key==='ArrowDown'?1:-1);
    const selected=items[(next+items.length)%items.length];
    selected.focus({preventScroll:true});
    selected.scrollIntoView({block:'nearest'});
  });

  function close(restore=false){
    if(!panel.isConnected)return;
    clearTimeout(refreshTimer);cancelAnimationFrame(frame);frame=0;
    locating=jumping=list.inert=false;
    dock(false);
    unsubscribe?.();
    unsubscribe=snapshot=current=selected=priorText=null;
    mountedRows.delete(blocks);
    visible=[];
    tree.sync([]);
    pager.remove();panel.remove();list.replaceChildren();
    if(sidebar){
      const prior=sidebar;sidebar=null;
      pin.hidden=false;panel.setAttribute('role','dialog');prior.closed();
    }
    trigger.setAttribute('aria-expanded','false');
    trigger.removeAttribute('aria-controls');
    if(restore)macSidebar.restore(previous?.isConnected?previous:trigger);
    previous=null;
  }

  async function jump(row){
    if(list.inert||pageBusy||composing)return;
    if(!pinned)close();
    else jumping=true;
    try{
      if(headingIndex.virtual()){
        await headingIndex.jump(row);
        if(!flow.store||flow.store.local(row)!==state.caret)return;
      }
      else{
        if(active&&!restoreParagraph())draw();
        if(state.raw||state.large)return;
        const target=blocks.find(block=>block.start===row.offset&&block.kind==='heading');
        if(!target)return;
        state.caret=row.offset;
        target.node.tabIndex=-1;
        target.node.focus({preventScroll:true});
        target.node.scrollIntoView({block:'start'});
      }
      if(pinned){
        position=row;
        mark();
        if(follow)reveal();
        sidebar?.jumped();
      }
    }finally{jumping=false}
  }
  const mountedRows=new WeakMap();
  // A local heading commit keeps the same blocks array and updates just
  // one reader node. Cached outline captions still belong to the old text.
  hooks.mount.push((node,block)=>{
    if(block.kind==='heading'&&snapshot)mountedRows.delete(blocks);
  });
  function populate(){
    // An independent paragraph edit only shifts later UTF-16 offsets. Keep
    // the folded and filtered rows, but never reuse a temporary draft title.
    const local=active?.field&&currentProseHTML();
    const title=local!=null&&active.block.kind==='heading'&&local!==active.block.html;
    const current=!active?.field||local!=null&&!title;
    if(current&&snapshot&&mountedRows.get(blocks)===snapshot.rows){
      for(const row of snapshot.rows)row.offset=blocks[row.index].start;
      mark();
      return;
    }
    // A draft can add or remove several headings in one paste. Parse without
    // replacing the textarea, caret, or in-progress native undo state.
    const headings=current?blocks:title?
      blocks.map(b=>b===active.block?{...b,html:local}:b):renderDocument();
    const mounted=new Map(blocks.map(block=>[block.start,block]));
    const parser=new DOMParser(),rows=[];
    for(const [index,block] of headings.entries()){
      if(block.kind!=='heading')continue;
      const live=mounted.get(block.start);
      const heading=live?.html===block.html&&live.node.querySelector('h1,h2,h3,h4,h5,h6');
      const el=(heading&&!heading.querySelector('.image-missing')&&heading)
        ||parser.parseFromString(block.html,'text/html').body.firstElementChild;
      if(!el||!/^H[1-6]$/.test(el.tagName))continue;
      const copy=el.cloneNode(true);
      for(const img of copy.querySelectorAll('img'))img.replaceWith(img.alt);
      const title=copy.textContent.trim()||'无标题';
      rows.push({page:0,offset:block.start,index,level:+el.tagName[1],title,key:headingIndex.normalize(title)});
    }
    const count=sectionNumbers.counter();
    for(const row of rows)row.number=count(row.level);
    snapshot={rows,done:true};
    if(current)mountedRows.set(blocks,rows);
    update();
  }
  function here(scroll=false){
    // The final heading cannot always scroll to the top. A delayed scroll
    // from textarea layout must not move the outline to an earlier chapter
    // while that heading is focused and visible.
    if(scroll&&active?.field===document.activeElement&&active.node.classList.contains('heading')){
      const field=active.field.getBoundingClientRect(),pane=scrollPane.getBoundingClientRect();
      if(field.bottom>pane.top&&field.top<pane.bottom)scroll=false;
    }
    if(!scroll&&active){
      if(headingIndex.virtual()&&flow.store)return flow.cursor();
      return {page:0,offset:active.start+(active.field?.selectionStart??0)};
    }
    const top=scrollPane.getBoundingClientRect().top+60;
    let i=0,j=blocks.length;
    while(i<j){
      const mid=(i+j)>>1;
      if(blocks[mid].node.getBoundingClientRect().top<=top)i=mid+1;
      else j=mid;
    }
    const offset=blocks[Math.max(0,i-1)]?.start??0;
    if(state.large&&flow.store)return flow.store.point(offset);
    return {page:0,offset};
  }
  function observe(){
    if(headingIndex.virtual()&&flow.store){
      if(!unsubscribe)unsubscribe=headingIndex.watch(panel,data=>{
        // While a fresh scan is still waiting for its first batch, do
        // not let a click navigate to a stale offset in the previous text.
        if(!data.done&&!data.error&&!data.rows.length&&snapshot?.rows.length){
          list.inert=true;
          empty.hidden=false;empty.textContent='正在更新标题…';
          return;
        }
        list.inert=false;snapshot=data;update();
        if(follow||locating)reveal();
      });
    }else{
      unsubscribe?.();unsubscribe=null;
      priorText=state.text;list.inert=false;
      populate();
      if(follow||locating)reveal();
    }
  }
  function track(scroll=false){
    if(!panel.isConnected||jumping||state.raw||pageBusy||composing)return;
    cancelAnimationFrame(frame);
    frame=requestAnimationFrame(()=>{
      frame=0;
      if(!panel.isConnected||jumping||pageBusy||composing)return;
      position=here(scroll);
      const old=selected;
      mark();
      if(locating||follow&&old!==selected)reveal();
    });
  }
  scrollPane.addEventListener('scroll',()=>track(true),{passive:true});
  document.addEventListener('selectionchange',()=>{
    if(pinned&&active?.field&&document.activeElement===active.field)track();
  });
  paper.addEventListener('focusin',()=>{if(pinned)track()});
  function toggle(){
    if(panel.isConnected)return close(true);
    display();
  }
  sidebarOutline={
    get flat(){return flat},
    dismiss(){if(!sidebar)close()},
    present(fixed){
      if(sidebar){
        const prior=sidebar;
        dock(false);sidebar=null;
        prior.closed();
        pin.hidden=false;panel.setAttribute('role','dialog');
        document.body.append(panel);
      }
      if(!panel.isConnected)display();
      if(!panel.isConnected)return;
      dock(fixed);
      search.focus({preventScroll:true});search.select();
    },
    show(host,closed,jumped){
      if(panel.isConnected)close();
      display({host,closed,jumped});
    },
    close(){if(sidebar)close()}
  };
  function display(side){
    if(state.raw||pageBusy||(headingIndex.virtual()&&!flow.store))return;
    previous=document.activeElement===document.body?trigger:document.activeElement;
    sidebar=side;
    if(side){
      side.host.append(panel);
      pin.hidden=true;panel.setAttribute('role','region');dock(true);
    }else document.body.append(panel);
    first=0;search.value='';position=here();
    observe();
    trigger.setAttribute('aria-expanded','true');
    trigger.setAttribute('aria-controls',panel.id);
    search.focus({preventScroll:true});
    list.querySelector('[aria-current]')?.scrollIntoView({block:'nearest'});
  }
  function outside(event){
    if(!pinned&&panel.isConnected&&!panel.contains(event.target)&&!trigger.contains(event.target))close();
  }
  document.addEventListener('pointerdown',outside,true);
  document.addEventListener('focusin',outside);
  document.addEventListener('keydown',event=>{
    if(!panel.isConnected||event.isComposing||event.keyCode===229||event.key!=='Escape')return;
    if(pinned&&!panel.contains(event.target))return;
    event.preventDefault();event.stopPropagation();close(true);
  },true);
  hooks.status.push(()=>{
    trigger.hidden=state.raw;
    trigger.disabled=pageBusy;
    if(trigger.hidden)close();
    if(!pinned||pageBusy)return;
    track();
    if(headingIndex.virtual()?!!unsubscribe:!unsubscribe&&priorText===state.text)return;
    clearTimeout(refreshTimer);
    list.inert=true;
    refreshTimer=setTimeout(()=>{
      if(!pinned)return;
      position=here();observe();
    },160);
  });
  resetHooks.push(()=>{close();tree=outlineTree()});
});
