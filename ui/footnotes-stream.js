// Bound rows are keyed by immutable file page and local UTF-16 position.
// Recompute an on-screen marker's position if an earlier block was edited.
const streamFootnotes=(()=>{
  const positions=new WeakMap();
  const selector='span.footnote-ref,aside.footnote[data-label]';
  let serial=0;
  const key=el=>el.dataset.label.toLowerCase();
  const enabled=()=>!pageBusy && !state.raw && !composing && (state.large||state.dense);
  function action(text,label,fn) {
    const button=document.createElement('button');
    button.type='button';
    button.textContent=text;
    button.className='footnote-back';
    button.setAttribute('aria-label',label);
    button.onclick=e=>{e.stopPropagation();e.preventDefault();fn();};
    return button;
  }
  async function go(point,definition) {
    const token=++serial;
    const store=flow.store;
    if (!enabled() || !store || !await flow.jump(point,undefined,false)) return;
    if (!enabled() || store!==flow.store || token!==serial) return;
    const markers=paper.querySelectorAll(definition?'aside.footnote[data-label]':'span.footnote-ref');
    for (const marker of markers) {
      if (!footnoteIndex.same(positions.get(marker)?.(),point)) continue;
      state.caret=store.local(point);
      if (definition) marker.tabIndex=-1;
      marker.focus({preventScroll:true});
      marker.scrollIntoView({block:'center'});
      return;
    }
    notify('已定位到脚注所在段落');
  }
  async function lookup(marker,alive,more=false) {
    const point=positions.get(marker)?.();
    if (!point || !enabled()) return;
    const result=await footnoteIndex.lookup(key(marker),point,
      ()=>enabled() && marker.isConnected && alive(),more);
    if (result) {
      for (const el of paper.querySelectorAll(selector)) {
        if (positions.has(el)) paint(el);
      }
    }
    return result;
  }
  function paint(el) {
    const entry=footnoteIndex.get(key(el));
    const number=footnoteIndex.done && !entry?.definition ? '[^'+el.dataset.label+']' :
      entry?.number||el.dataset.note||el.dataset.label;
    const sup=el.querySelector('sup');
    if (sup.textContent!==String(number)) sup.textContent=number;
    if (el.matches('.footnote-ref')) {
      el.setAttribute('aria-label','脚注 '+number);
      return;
    }
    const group=el.querySelector('.footnote-returns');
    const rows=entry?.refs||[];
    group.replaceChildren();
    const last=Math.floor(Math.max(0,rows.length-1)/24)*24;
    const base=Math.min(group.start||0,last);
    if (base) group.append(action('‹','上一组引用',()=>{group.start=base-24;paint(el);}));
    for (let i=base;i<Math.min(base+24,rows.length);i++) {
      group.append(action(rows.length===1?'↩':'↩'+(i+1),
        '返回脚注 '+number+' 的第 '+(i+1)+' 处引用',async ()=>{
          // Another visible block may have changed since this link was painted.
          const item=entry===footnoteIndex.get(key(el)) ? entry :
            (await lookup(el,()=>el.isConnected))?.entry;
          if (item?.refs[i]) await go(item.refs[i],false);
          else notify('引用位置已更改，请重新选择');
        }));
    }
    if (base+24<rows.length) {
      group.append(action('›','下一组引用',()=>{group.start=base+24;paint(el);}));
    } else if (!footnoteIndex.done) {
      const search=action(rows.length?'更多引用':'查找引用','查找脚注引用',async ()=>{
        search.disabled=true;
        const previous=rows.length,token=++serial;
        const found=await lookup(el,()=>token===serial,true);
        search.disabled=false;
        if (found && (found.entry?.refs.length||0)===previous && found.done) notify('没有更多引用');
      });
      group.append(search);
    }
  }
  function mount(node,block,peek,clear) {
    const elements=node.querySelectorAll(selector);
    if (!elements.length) return;
    const rows=call({op:'scanNotes',text:state.text.slice(block.start,block.end),inline:state.inline});
    let index=0;
    for (const marker of elements) {
      const definition=marker.matches('aside');
      const row=rows[index++];
      if (!row || row.label.toLowerCase()!==key(marker) || row.definition!==definition) continue;
      positions.set(marker,()=>flow.store?.point(block.start+row.offset));
      if (definition) {
        for (const back of marker.querySelectorAll(':scope > .footnote-back')) back.remove();
        const group=document.createElement('span');
        group.className='footnote-returns';
        marker.querySelector('sup').after(group);
      } else {
        marker.tabIndex=0;
        marker.setAttribute('role','link');
        marker.onpointerenter=marker.onfocus=peek;
        marker.onpointerleave=marker.onblur=clear;
        marker.onclick=async e=>{
          e.preventDefault();
          e.stopPropagation();
          clear();
          const token=++serial;
          const found=await lookup(marker,()=>token===serial);
          if (!found || token!==serial) return;
          if (found.entry?.definition) await go(found.entry.definition,true);
          else notify('没有找到对应脚注');
        };
        marker.onkeydown=e=>{
          if (e.key==='Enter'||e.key===' ') {e.preventDefault();marker.click();}
        };
      }
      paint(marker);
    }
  }
  hooks.start.push(()=>{
    document.addEventListener('keydown',e=>{if(e.key==='Escape') serial++;});
    pageReset.push(()=>serial++);
  });
  return {mount,async peek(link,alive) {
    // Passing the pointer over a reference while scrolling must not start a scan.
    await new Promise(resolve=>setTimeout(resolve,120));
    if (!alive()) return;
    const found=await lookup(link,alive);
    if (found) return found.entry?.definition?.excerpt||'没有找到对应脚注';
  }};
})();
