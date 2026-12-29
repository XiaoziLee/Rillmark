(() => {
  const reference='span.footnote-ref';
  const definition='aside.footnote[data-note]';
  let owner,tip;
  function clear() {
    if (!tip) return;
    owner.removeAttribute('aria-describedby');
    tip.remove();
    owner=tip=null;
  }
  function info(link) {
    const back=link.matches('.footnote-back');
    const note=back?link.closest(definition):link;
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
    if (block) state.caret=block.start;
    dest.tabIndex=dest.matches(reference)?0:-1;
    dest.focus({preventScroll:true});
    dest.scrollIntoView({block:'center'});
  }
  hooks.mount.push((node,block)=>{
    if (block.kind==='export' || state.raw || !block.html?.includes('footnote')) return;
    if (state.large || state.dense) {
      streamFootnotes.mount(node,block,peek,clear);
      return;
    }
    for (const link of node.querySelectorAll('span.footnote-ref,span.footnote-back')) {
      const ref=link.matches(reference);
      const number=(ref?link:link.closest(definition)).dataset.note;
      link.tabIndex=0;
      link.setAttribute('role','link');
      link.setAttribute('aria-label',ref?'脚注 '+number:'返回脚注 '+number+' 的第 '+link.dataset.ref+' 处引用');
      link.onclick=jump;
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
    scrollPane.addEventListener('scroll',clear,{passive:true});
    window.addEventListener('resize',clear);
  });
})();
