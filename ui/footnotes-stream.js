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
    button.onmousedown=e=>e.preventDefault();
    button.onclick=e=>{e.stopPropagation();e.preventDefault();if(button.isConnected&&!switching)fn();};
    return button;
  }
  async function go(point,definition) {
    const token=++serial;
    const store=flow.store;
    const valid=()=>enabled()&&!switching&&store===flow.store&&token===serial;
    if (!valid() || !store || !await flow.jump(point,undefined,false,valid) || !valid()) return;
    // The viewport can arrive first as unparsed text. Share its pending
    // lookup instead of giving up or starting a second file scan. A click,
    // keystroke or scroll during the wait gives control back to the writer.
    if(paper.hasAttribute('data-context-pending')){
      const first=store.pieces[0].page;
      try{
        if(!await flow.readContext(first))return;
      }catch{return} // refreshContext reports the read error.
      if(!valid()||active||store.pieces[0].page!==first||store.local(point)==null)return;
    }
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
  async function lookup(marker,alive,more=false,preview=false) {
    const point=positions.get(marker)?.();
    if (!point || !enabled()) return;
    const result=await footnoteIndex.lookup(key(marker),point,
      ()=>enabled() && marker.isConnected && alive(),more,preview);
    if (result) {
      for (const el of paper.querySelectorAll(selector+',.inline-sheet aside.mac-definition')) {
        if (positions.has(el)) paint(el);
      }
    }
    return result;
  }
  function paint(el) {
    const entry=footnoteIndex.get(key(el));
    const number=footnoteIndex.done && !entry?.definition ? '[^'+el.dataset.label+']' :
      entry?.number||el.dataset.note||el.dataset.label;
    const sup=el.querySelector(':scope > sup');
    if(sup?.classList.contains('mac-note')){
      el.setAttribute('aria-label','脚注 '+el.dataset.label);
      return;
    }
    if (sup&&!sup.classList.contains('mac-note-head')&&sup.textContent!==String(number)) sup.textContent=number;
    if (el.matches('.footnote-ref')) {
      el.setAttribute('aria-label','脚注 '+number);
      return;
    }
    const group=el.querySelector('.footnote-returns');
    // Editing invalidates the page index. Keep the known arrow count
    // for earlier references only. Resolve their positions again on use.
    const live=group.owner;
    if(live&&entry){
      const point=positions.get(el)?.();
      let count=0;
      for(const p of entry.refs){
        if(!point||p.page>point.page||p.page===point.page&&p.offset>=point.offset)break;
        count++;
      }
      live.noteReturns={key:key(el),count};
    }
    const count=entry?.refs.length??(live?.noteReturns?.key===key(el)?live.noteReturns.count:0);
    group.replaceChildren();
    const last=Math.floor(Math.max(0,count-1)/24)*24;
    const base=Math.min(group.start||0,last);
    if (base) group.append(action('‹','上一组引用',()=>{group.start=base-24;paint(el);}));
    for (let i=base;i<Math.min(base+24,count);i++) {
      group.append(action(count===1?'↩':'↩'+(i+1),
        '返回脚注 '+number+' 的第 '+(i+1)+' 处引用',async ()=>{
          // Another visible block may have changed since this link was painted.
          const token=++serial;
          const item=entry&&entry===footnoteIndex.get(key(el)) ? entry :
            (await lookup(el,()=>serial===token))?.entry;
          if(token!==serial||!el.isConnected)return;
          if (item?.refs[i]) await go(item.refs[i],false);
          else notify('引用位置已更改，请重新选择');
        }));
    }
    if (base+24<count) {
      group.append(action('›','下一组引用',()=>{group.start=base+24;paint(el);}));
    } else if (!footnoteIndex.done) {
      const search=action(count?'更多引用':'查找引用','查找脚注引用',async ()=>{
        search.disabled=true;
        const previous=count,token=++serial;
        const found=await lookup(el,()=>token===serial,true);
        search.disabled=false;
        if (found && (found.entry?.refs.length||0)===previous && found.done) notify('没有更多引用');
      });
      group.append(search);
    }
    if(live)for(const button of group.children)button.tabIndex=-1;
  }
  function returns(el,owner,start){
    const group=document.createElement('span');
    group.className='footnote-returns';group.owner=owner;
    positions.set(el,()=>owner===active?flow.store?.point(owner.start+start):null);
    el.append(group);
    paint(el);
  }
  async function follow(e,clear){
    e.preventDefault();
    e.stopPropagation();
    clear();
    const token=++serial;
    const found=await lookup(e.currentTarget,()=>token===serial);
    if (!found || token!==serial) return;
    if (found.entry?.definition) await go(found.entry.definition,true);
    else notify('没有找到对应脚注');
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
        if(marker.classList.contains('mac-definition'))marker.append(group);
        else marker.querySelector('sup').after(group);
      } else {
        marker.tabIndex=0;
        marker.setAttribute('role','link');
        marker.onpointerenter=marker.onfocus=peek;
        marker.onpointerleave=marker.onblur=clear;
        marker.onclick=e=>{if(!writingNotes.edit(e,block))return follow(e,clear)};
        marker.onkeydown=e=>{
          if (e.key==='Enter'||e.key===' ') {e.preventDefault();marker.click();}
        };
      }
      paint(marker);
    }
  }
  hooks.start.push(()=>{
    for(const type of ['keydown','pointerdown','wheel'])
      document.addEventListener(type,()=>serial++,{capture:true,passive:true});
    hooks.changes.push(()=>serial++);
    pageReset.push(()=>serial++);
  });
  return {mount,follow,returns,bind:(marker,point)=>positions.set(marker,point),async peek(link,alive) {
    // Passing the pointer over a reference while scrolling must not start a scan.
    await new Promise(resolve=>setTimeout(resolve,120));
    if (!alive()) return;
    const found=await lookup(link,alive,false,true);
    if (found?.partial) return '按住 ⌘ 点按，继续查找脚注';
    if (found) return found.entry?.definition?.excerpt||'没有找到对应脚注';
  }};
})();
