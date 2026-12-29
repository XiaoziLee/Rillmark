// Use the actual heading tree, so jumping from H1 to H4 never creates
// synthetic "0" sections. Display-only prefixes do not affect fragments,
// text selection, source offsets, or the spelling of repeated titles.
const sectionNumbers=(()=>{
  let mode='off',unsubscribe,job,ordinalMap,n=0,queued=false;
  function counter(){
    const stack=[{level:0,children:0,label:''}];
    let count=0;
    return level=>{
      while(stack.length>1&&stack.at(-1).level>=level)stack.pop();
      const parent=stack.at(-1),label=(parent.label?parent.label+'.':'')+(++parent.children);
      stack.push({level,children:0,label});
      return {label,ordinal:++count};
    };
  }
  let format={};
  function digits(n,kind){
    if(kind==='decimal-leading-zero')return String(n).padStart(2,'0');
    if(kind?.endsWith('-alpha')){
      let result='';
      while(n>0){
        n--;
        result=String.fromCharCode(65+n%26)+result;
        n=Math.floor(n/26);
      }
      return kind==='lower-alpha'?result.toLowerCase():result;
    }
    if(kind?.endsWith('-roman')&&n<=3999){
      let result='';
      for(const [size,part] of [[1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],
        [50,'L'],[40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']]){
        while(n>=size){n-=size;result+=part}
      }
      return kind==='lower-roman'?result.toLowerCase():result;
    }
    return String(n);
  }
  function label(number,style,config=format){
    const plain=style==='linear'?String(number.ordinal):number.label;
    const body=config.style?plain.split('.').map(part=>digits(+part,config.style)).join('.'):plain;
    return (config.prefix||'')+body+(config.suffix??(style==='linear'?'.':''))+'\u00a0';
  }
  function decorate(node){
    const {section,ordinal}=node.dataset;
    if(!section||!ordinal||!Object.keys(format).length){
      node.removeAttribute('data-number-tree');node.removeAttribute('data-number-linear');return;
    }
    for(const style of ['tree','linear']){
      const name='data-number-'+style;
      const value=label({label:section,ordinal},style);
      if(node.getAttribute(name)!==value)node.setAttribute(name,value);
    }
  }
  function configure(next){
    format=next;
    // Only republish existing decorations. The heading index can keep scanning
    // in the background and the editor retains its selection and undo history.
    document.querySelectorAll(':is(#paper,#outline-panel) [data-section]').forEach(decorate);
  }
  function project(article,style=mode,outline=null,config=format){
    if(style==='off')return;
    const next=counter(),entries=new Map();
    for(const h of article.children){
      if(!/^H[1-6]$/.test(h.tagName))continue;
      const number=next(+h.tagName[1]);
      const prefix=label(number,style,config);
      h.prepend(prefix);
      entries.set('#rm-section-'+number.ordinal,prefix);
    }
    for(const root of [article.querySelectorAll('.doc-toc a'),outline?.querySelectorAll('a')||[]]){
      for(const link of root){
        const prefix=entries.get(link.getAttribute('href'));
        if(prefix)link.prepend(prefix);
      }
    }
  }
  function stamp(node,data){
    if(!node)return;
    if(!data){
      node.removeAttribute('data-section');node.removeAttribute('data-ordinal');decorate(node);return;
    }
    if(node.dataset.section!==data.label)node.dataset.section=data.label;
    if(node.dataset.ordinal!==String(data.ordinal))node.dataset.ordinal=data.ordinal;
    decorate(node);
  }
  function invalidate(){
    unsubscribe?.();unsubscribe=null;job=null;ordinalMap=null;n=0;
  }
  function publish(snapshot){
    if(job!==snapshot){
      ordinalMap=new Map();n=0;job=snapshot;
    }
    while(n<job.rows.length){
      const row=job.rows[n++];
      ordinalMap.set(row.page+'/'+row.offset,row.number);
    }
    schedule();
  }
  function mounted(){
    queued=false;
    if(mode==='off'||state.raw){invalidate();return}
    if(headingIndex.virtual()){
      if(!flow.store)return;
      const headings=blocks.filter(b=>b.kind==='heading'&&b.node?.isConnected);
      // Subscribe only once a heading is visible. Do not force a read on
      // startup for a virtual document made entirely of regular paragraphs.
      if(headings.length&&!unsubscribe)unsubscribe=headingIndex.watch(paper,publish);
      for(const b of headings){
        const {page,offset}=state.large?flow.store.point(b.start):{page:0,offset:b.start};
        stamp(b.node.querySelector(':scope > :is(h1,h2,h3,h4,h5,h6)'),ordinalMap?.get(page+'/'+offset));
      }
      return;
    }
    invalidate();
    const next=counter();
    for(const b of blocks){
      if(b===active?.block&&active.field){
        const text=active.field.value;
        if(!text||!/(?:^|\n) {0,3}(?:#{1,6}(?:\s|$)|[-=]+[ \t]*(?:\n|$))/.test(text))continue;
        if(text.length<=32000){
          for(const item of call({op:'render',text,inline:state.inline})){
            if(item.kind==='heading')next(+item.html[2]);
          }
          continue;
        }
      }
      if(b.kind!=='heading')continue;
      const h=b.node?.querySelector(':scope > :is(h1,h2,h3,h4,h5,h6)');
      stamp(h,next(+(h?.tagName[1]||b.html[2])));
    }
  }
  function schedule(){
    if(!queued&&mode!=='off'){
      queued=true;queueMicrotask(mounted);
    }
  }
  function set(value){
    mode=value;
    document.documentElement.dataset.numbering=value;
    if(value==='off')invalidate();
    else mounted();
  }
  hooks.mount.push((node,b)=>{if(b.kind==='heading')schedule()});
  hooks.update.push(schedule);
  hooks.start.push(()=>pageReset.push(invalidate));
  return {set,counter,stamp,project,label,mode:()=>mode,configure,format:()=>({...format})};
})();
