// Resolve decoded fragments against heading text only. Repeated headings get
// a stable -1, -2, ... suffix in source order. Raw user strings are never
// selectors, element IDs or destinations passed to a browser API.
function headingAnchors() {
  const names=new Map(),counts=new Map();
  const normalize=value=>value.trim().normalize().toLowerCase();
  const slug=value=>value.replace(/[^\p{L}\p{N}\p{M}\p{So}_\s-]/gu,'').trim().replace(/\s+/g,'-');
  function add(title,target) {
    const name=normalize(title), base=slug(name)||name;
    if (!base) return;
    let number=counts.get(base)||0;
    let candidate;
    do {
      candidate=base+(number?'-'+number:'');
      number++;
    } while (names.has(candidate));
    counts.set(base,number);
    names.set(candidate,target);
    if (!names.has(name)) names.set(name,target);
  }
  function get(fragment) {
    let name;
    try { name=normalize(decodeURIComponent(fragment)); }
    catch { name=normalize(fragment); }
    return names.get(name)||names.get(slug(name));
  }
  return {add,get};
}
function headingCaption(el) {
  const copy=el.cloneNode(true);
  for (const image of copy.querySelectorAll('img')) image.replaceWith(image.alt);
  return copy.textContent.trim();
}

// The renderer exposes a relative document address both as a navigation
// key and as the default tooltip. Explicit human-authored titles survive.
function stripDocumentPaths(article) {
  // Standalone exports use the author's fallback image. Never include the
  // list of private alternative paths in either ordinary or streamed HTML.
  for(const img of article.querySelectorAll('img[data-variants]'))img.removeAttribute('data-variants');
  for(const item of article.querySelectorAll('[data-media-path]')){
    item.removeAttribute('data-media-alternatives');
    item.removeAttribute('data-media-path');item.removeAttribute('data-media');
    for(const name of ['width','height','muted','loop'])item.removeAttribute('data-player-'+name);
  }
  for (const link of article.querySelectorAll('[data-external]')) {
    if(link.getAttribute('title')===link.dataset.external)link.removeAttribute('title');
    link.removeAttribute('data-external');
  }
  for (const link of article.querySelectorAll('[data-document]')) {
    if (link.getAttribute('title')===link.dataset.document) link.removeAttribute('title');
    link.removeAttribute('data-document');
  }
}

// Reuse TOC IDs where present. Emit only generated local destinations in
// exported documents, leaving unresolved and external links non-navigable.
function projectHeadingAnchors(article) {
  stripDocumentPaths(article);
  const links=article.querySelectorAll('a[data-heading]');
  if (!links.length) return;
  const table=headingAnchors();
  let ordinal=0;
  for (const element of article.children) {
    if (!/^H[1-6]$/.test(element.tagName)) continue;
    const id='rm-section-'+(++ordinal);
    table.add(headingCaption(element),{element,id});
  }
  for (const link of links) {
    const target=table.get(link.dataset.heading);
    link.removeAttribute('data-heading');
    if (!target) continue;
    target.element.id=target.id;
    link.setAttribute('href','#'+target.id);
  }
}

const jumpHeadingFragment=(() => {
  const history=[];
  const button=document.createElement('button');
  button.type='button';
  button.id='heading-return';
  const selector='a[data-heading]',formula='a[data-equation]';
  let stop,serial=0,searching=false;
  function status() {
    button.hidden=state.raw || (!searching && !history.length);
    button.disabled=pageBusy;
    button.textContent=searching?'取消查找':'← 返回链接';
    button.title=searching?'正在查找标题，按 Esc 取消':'返回刚才的链接 (Alt + ←)';
  }
  function cancel() {
    serial++;
    stop?.();
    stop=null;
    searching=false;
    status();
  }
  function focus(el,start) {
    state.caret=start;
    if (!el.hasAttribute('tabindex')) el.tabIndex=-1;
    el.focus({preventScroll:true});
    el.scrollIntoView({block:'center'});
  }
  function remember(origin) {
    if (!origin) return;
    history.push(origin);
    if (history.length>32) history.shift();
    status();
  }
  async function back() {
    if (searching) return cancel();
    if (composing||pageBusy||state.raw||!history.length) return;
    const {point,index,documentLink,equation}=history.pop();
    status();
    let at=point.offset;
    if (headingIndex.virtual()) {
      if (!await flow.jump(point,undefined,false)) return;
      at=flow.store?.local(point);
    } else if (active) draw();
    const block=blocks.find(b=>b.start<=at && at<=b.end);
    if (!block) return notify('原链接位置已改变');
    const link=block.node.querySelectorAll(documentLink?'a[data-document]':equation?formula:selector)[index];
    focus(link||block.node,block.start);
  }
  // Subscribe only until the target is known. The existing outline index
  // pauses at this prefix if no other outline or TOC observer needs it.
  function findVirtual(fragment,origin) {
    const token=++serial, table=headingAnchors();
    let seen=0,finished=false;
    searching=true;
    status();
    const unsubscribe=headingIndex.watch(button,job=>{
      if (finished||token!==serial) return;
      while (seen<job.rows.length) {
        const row=job.rows[seen++];
        table.add(row.title,row);
      }
      const target=table.get(fragment);
      if (!target&&!job.done&&!job.error) return;
      finished=true;
      queueMicrotask(async ()=>{
        if (token!==serial) return;
        stop?.();
        stop=null;
        searching=false;
        status();
        if (!target) return notify(job.error||'没有找到对应标题');
        const store=flow.store;
        await headingIndex.jump(target);
        if (token===serial && store===flow.store && store?.local(target)===state.caret) remember(origin);
      });
    });
    stop=unsubscribe;
  }
  function jump(fragment,origin) {
    if (composing || pageBusy || state.raw) return;
    cancel();
    if (headingIndex.virtual()) return findVirtual(fragment,origin);
    if (active) draw();
    const table=headingAnchors();
    for (const candidate of blocks) {
      if (candidate.kind==='heading') table.add(headingCaption(candidate.node),candidate);
    }
    const target=table.get(fragment);
    if (!target) return notify('没有找到对应标题');
    remember(origin);
    focus(target.node,target.start);
  }
  async function followEquation(event,block,index){
    event.preventDefault();event.stopPropagation();
    if(composing||pageBusy||switching||state.raw)return;
    const link=event.currentTarget;
    const id=link.getAttribute('data-equation').slice(1);
    if(link.textContent.includes('??'))return notify('这个公式引用还没有对应编号');
    cancel();
    const virtual=headingIndex.virtual(),store=flow.store,token=serial;
    const point=virtual?store.point(block.start):{page:0,offset:block.start};
    if(virtual){
      let where;
      try{where=mathLinkPoint(id,block.start)}catch(error){return notify(error.message)}
      if(!where)return notify('暂时无法定位这个公式，请等待编号更新');
      const valid=()=>token===serial&&store===flow.store&&!state.raw;
      const moved=await flow.jump(where,undefined,false,valid);
      if(!moved||!valid())return;
    }else if(active)draw();
    const targets=Array.from(paper.querySelectorAll('[id^="rm-eq-"]')).filter(el=>el.id===id);
    const target=targets.length===1&&blocks.find(b=>b.node.contains(targets[0]));
    if(virtual||target)remember({point,index,equation:true});
    if(!target)return notify('未找到唯一的公式标签');
    focus(target.node,target.start);
  }
  function follow(event,block,index) {
    event.preventDefault();
    event.stopPropagation();
    const point=headingIndex.virtual()?flow.store.point(block.start):{page:0,offset:block.start};
    jump(event.currentTarget.dataset.heading,{point,index});
  }
  hooks.mount.push((node,block)=>{
    if (block.kind==='export' || state.raw) return;
    if(block.html?.includes('data-equation='))node.querySelectorAll(formula).forEach((link,index)=>{
      if(link.textContent.includes('??'))return;
      link.setAttribute('role','link');
      link.title='跳到公式，按 Alt + ← 返回';
      link.tabIndex=0;
      link.onclick=e=>followEquation(e,block,index);
      link.onkeydown=e=>{if(e.key==='Enter')void followEquation(e,block,index)};
    });
    if(!block.html?.includes('data-heading='))return;
    node.querySelectorAll(selector).forEach((link,index)=>{
      link.setAttribute('role','link');
      link.tabIndex=0;
      const editOnClick=desktop&&window.__rillMac===true;
      if(editOnClick&&!state.readOnly)link.setAttribute('aria-description','单击编辑链接，按住 ⌘ 单击跳转');
      link.onclick=e=>{
        if(editOnClick&&!state.readOnly&&!e.metaKey&&!e.ctrlKey)return;
        follow(e,block,index);
      };
      link.onkeydown=e=>{if (e.key==='Enter') follow(e,block,index);};
    });
  });
  hooks.start.push(()=>{
    document.body.append(button);
    button.onclick=back;
    status();
    pageReset.push(()=>{history.length=0;cancel();});
    hooks.status.push(()=>{
      if (searching && state.raw) cancel();
      if (button.hidden!==Boolean(state.raw || (!searching&&!history.length)) || button.disabled!==pageBusy) status();
    });
    hooks.changes.push((start,end,value)=>{
      if (searching) cancel();
      if (!state.large) for (const entry of history) {
        if (entry.point.offset>=end) entry.point.offset+=value.length-end+start;
      }
    });
    hooks.key.push((event,key)=>{
      if ((searching && key==='escape') || (history.length && event.altKey && key==='arrowleft' &&
          !state.raw && !event.target.closest('input,textarea,dialog'))) {
        event.preventDefault();
        void back();
        return true;
      }
      return false;
    });
  });
  return jump;
})();
