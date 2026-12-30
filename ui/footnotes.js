const writingNotes=(() => {
  const mac=desktop&&window.__rillMac===true;
  const reference='span.footnote-ref';
  const definition='aside.footnote[data-note]';
  let owner,tip,tipScroll;
  function clear() {
    if (!tip) return;
    owner.removeAttribute('aria-describedby');
    tip.remove();
    owner=tip=null;
  }
  function info(link) {
    const back=link.matches('.footnote-back');
    const note=back?link.closest('aside[data-label]'):link;
    const scope=link.closest('.flow-run')||paper;
    return {back,scope,label:note.dataset.label.toLowerCase(),occurrence:link.dataset.ref};
  }
  function find({back,scope,label,occurrence}) {
    // Never interpolate arbitrary labels into a CSS selector or URL.
    for (const el of scope.querySelectorAll(back?reference:definition)) {
      if ((!back || el.dataset.ref===occurrence) && el.dataset.label.toLowerCase()===label) return el;
    }
  }
  function peek(event) {
    const link=event.currentTarget;
    if (owner===link || composing || pageBusy) return;
    clear();
    if (state.large || state.dense) {
      showTip(link,'正在查找脚注…');
      streamFootnotes.peek(link,()=>owner===link).then(body=>{
        if (owner===link && link.isConnected) showTip(link,body);
      });
      return;
    }
    const note=find(info(link));
    if (!note) return;
    const body=Array.from(note.childNodes)
      .filter(el=>el.nodeType!==1 || !el.matches('sup,.footnote-back'))
      .map(el=>el.textContent.trim()).join(' ').trim();
    showTip(link,body);
  }
  function showTip(link,body) {
    clear();
    if (!body) return;
    owner=link;
    tipScroll=scrollPane.scrollTop;
    tip=document.createElement('div');
    tip.id='footnote-preview';
    tip.setAttribute('role','tooltip');
    tip.textContent=body.length>500?body.slice(0,500)+'…':body;
    document.body.append(tip);
    link.setAttribute('aria-describedby',tip.id);
    const rect=link.getBoundingClientRect();
    const left=Math.max(8,Math.min(rect.left-8,innerWidth-tip.offsetWidth-8));
    const top=rect.bottom+tip.offsetHeight+12<=innerHeight ? rect.bottom+6 : rect.top-tip.offsetHeight-6;
    tip.style.left=left+'px';
    tip.style.top=Math.max(8,top)+'px';
  }
  function jump(event) {
    event.preventDefault();
    event.stopPropagation();
    if (composing || pageBusy) return;
    clear();
    const target=info(event.currentTarget);
    // The typing field commits through replaceActive. Resolve the label in
    // the new render, since editing an earlier reference can renumber notes.
    if (active && target.scope===paper) draw();
    const dest=find(target);
    if (!dest?.isConnected) return notify('该脚注或引用已更改');
    const block=blocks.find(b=>b.node===dest.closest('section.block'));
    if (block) {
      state.caret=block.start;
      if(mac&&target.back){
        const text=state.text.slice(block.start,block.end);
        const rows=call({op:'scanNotes',text,inline:state.inline}).filter(row=>!row.definition);
        const marks=[...block.node.querySelectorAll(reference)];
        const row=rows[marks.indexOf(dest)];
        if(rows.length===marks.length&&row?.label.toLowerCase()===target.label)state.caret+=row.offset;
      }
    }
    dest.tabIndex=dest.matches(reference)?0:-1;
    dest.focus({preventScroll:true});
    dest.scrollIntoView({block:'center'});
  }
  // A reader click edits the original spelling, even when several
  // identical labels and code samples occur in one paragraph. Keyboard
  // activation and Command-click keep the navigation path.
  function edit(e,block){
    if(!mac||e.type!=='click'||!e.detail||e.metaKey||e.ctrlKey||e.altKey||e.shiftKey||
       state.raw||state.readOnly||sourceFragment(block)||block.kind==='table')return false;
    if(pageBusy||switching||composing||e.defaultPrevented||!getSelection().isCollapsed)return true;
    const link=e.currentTarget,node=block.node;
    if(!link.isConnected||!node?.contains(link)||block.end-block.start>8192)return false;
    const text=state.text.slice(block.start,block.end);
    const rows=macBlocks.readerMap(block,text,true)?.runs?.filter(r=>r.tag==='note');
    const marks=[...node.querySelectorAll(reference)];
    if(rows?.length!==marks.length)return false;
    const row=rows[marks.indexOf(link)];
    const label=link.querySelector('sup')?.firstChild;
    if(!row||!label||label.data!==text.slice(row.body,row.tail))return false;
    const hit=document.caretPositionFromPoint?.(e.clientX,e.clientY)??document.caretRangeFromPoint?.(e.clientX,e.clientY);
    const rect=label.parentElement.getBoundingClientRect();
    const local=(hit?.offsetNode??hit?.startContainer)===label?hit.offset??hit.startOffset:
      e.clientX<rect.left+rect.width/2?0:label.length;
    const at=block.start+row.body+(local===label.length?local:graphemeAt(label.data,local)[0]);
    e.preventDefault();e.stopPropagation();clear();
    draw(at,at,{still:true});
    return true;
  }
  function live(note,label,start){
    note.dataset.label=label;
    note.onpointerenter=peek;note.onpointerleave=clear;
    const owner=active;
    if(state.large||state.dense)streamFootnotes.bind(note,()=>owner===active?flow.store?.point(owner.start+start):null);
    note.onclick=e=>{
      if(!e.metaKey&&!e.ctrlKey||owner!==active||!note.isConnected||switching||composing||pageBusy)return;
      if(state.large||state.dense)streamFootnotes.follow(e,clear);
      else jump(e);
    };
  }
  // The label and punctuation stay visible in a definition. They are
  // ordinary editable source, never a list prefix that Backspace removes.
  function layout(text,block){
    if(!mac||!['paragraph','footnote'].includes(block.kind)||text.length>8192||
       sourceFragment(block)||!text.includes('[^'))return;
    const match=/^( {0,3})\[\^([^\[\]\\\r\n]{1,999})\]:[ \t]*/.exec(text);
    if(!match||!match[2].trim())return;
    const body=match[1].length+2,tail=body+match[2].length;
    const note={tag:'note-head',start:0,body,tail,end:match[0].length};
    const rows=[];
    let start=0;
    for(const line of text.split('\n')){
      if(rows.length>=128)return;
      const pad=start?/^[ \t]*/.exec(line)[0].length:note.end;
      rows.push({start,body:start+pad,end:start+line.length});
      start+=line.length+1;
    }
    return {tag:'aside',note,rows};
  }
  function decorate(node,block){
    if(block.kind!=='footnote'||block.end-block.start>8192)return;
    const source=state.text.slice(block.start,block.end);
    const note=node.querySelector(':scope > aside.footnote');
    const head=note?.querySelector(':scope > sup');
    const row=layout(source,block)?.note;
    if(!head||!row||note.dataset.label!==source.slice(row.body,row.tail))return;
    note.classList.add('mac-definition');
    head.className='mac-note-head';
    const key=document.createElement('span');key.className='mac-note-key';
    key.textContent=note.dataset.label;
    head.replaceChildren(source.slice(0,row.body),key,source.slice(row.tail,row.end));
    note.append(...note.querySelectorAll(':scope > .footnote-back'));
    // The source header already contains the writer's own space. An
    // HTML formatting newline here would add another on every blur.
    for(const child of [...note.childNodes]){
      if(child.nodeType===3&&!child.data.trim())child.remove();
    }
  }
  // While typing, only this field can add or remove a reference. Count
  // the other mounted paragraphs once, including any earlier definition.
  function ordinaryCounts(node){
    const counts=new Map(),prior=new Set();
    for(const mark of paper.querySelectorAll(reference+',aside.footnote[data-label]')){
      if(node.contains(mark))continue;
      const key=mark.dataset.label.toLowerCase();
      if(mark.matches(reference))counts.set(key,(counts.get(key)||0)+1);
      else if(mark.compareDocumentPosition(node)&Node.DOCUMENT_POSITION_FOLLOWING)prior.add(key);
    }
    return {counts,prior};
  }
  function returns(container,row){
    const owner=active,source=owner.field.value;
    const label=container.dataset.label=source.slice(row.body,row.tail);
    if(state.dense||state.large)return streamFootnotes.returns(container,owner,row.body-2);
    const key=label.toLowerCase();
    const {counts,prior}=owner.noteCounts??=ordinaryCounts(owner.node);
    if(prior.has(key))return;
    let count=counts.get(key)||0;
    if(source.includes('[^',row.end)){
      const rows=call({op:'scanNotes',text:source,inline:state.inline});
      count+=rows.filter(r=>!r.definition&&r.label.toLowerCase()===key).length;
    }
    for(let i=1;i<=count;i++){
      const back=document.createElement('button');
      back.type='button';back.tabIndex=-1;back.className='footnote-back';
      back.dataset.ref=i;
      back.textContent=count===1?'↩':'↩'+i;
      back.setAttribute('aria-label','返回脚注 '+label+' 的第 '+i+' 处引用');
      back.onmousedown=e=>e.preventDefault();
      back.onclick=e=>{
        if(owner===active&&back.isConnected&&!switching&&owner.field.value===source)jump(e);
      };
      container.append(back);
    }
  }
  hooks.mount.push((node,block)=>{
    if (block.kind==='export' || state.raw || !block.html?.includes('footnote')) return;
    if(mac)decorate(node,block);
    if(mac)for(const link of node.querySelectorAll(reference)){
      const sup=link.querySelector('sup');
      sup.className='mac-note';sup.textContent=link.dataset.label;
    }
    if (state.large || state.dense) {
      streamFootnotes.mount(node,block,peek,clear);
      return;
    }
    for (const link of node.querySelectorAll('span.footnote-ref,span.footnote-back')) {
      const ref=link.matches(reference);
      const number=(ref?link:link.closest(definition)).dataset.note;
      link.tabIndex=0;
      link.setAttribute('role','link');
      link.setAttribute('aria-label',ref?'脚注 '+(mac?link.dataset.label:number):'返回脚注 '+number+' 的第 '+link.dataset.ref+' 处引用');
      link.onclick=e=>{if(!ref||!edit(e,block))jump(e)};
      link.onkeydown=e=>{if(e.key==='Enter'||e.key===' ') jump(e);};
      if (ref) {
        link.onpointerenter=link.onfocus=peek;
        link.onpointerleave=link.onblur=clear;
      }
    }
  });
  hooks.start.push(()=>{
    resetHooks.push(clear);
    hooks.changes.push(clear);
    document.addEventListener('keydown',e=>{if(e.key==='Escape') clear();});
    document.addEventListener('pointerdown',clear,true);
    // A pending scroll notification from an undo can arrive after hover
    // even though the marker has not moved since the pointer entered it.
    scrollPane.addEventListener('scroll',()=>{
      if(!mac||tipScroll!==scrollPane.scrollTop||!owner?.isConnected)clear();
    },{passive:true});
    window.addEventListener('resize',clear);
  });
  return {edit,live,layout,returns};
})();
