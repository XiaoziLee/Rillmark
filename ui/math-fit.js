// Only the visible Mac writing surface adapts to the column. Use the
// natural width WebKit already laid out on overflow. No cloned MathML,
// offscreen ruler, or whole-document scan on each keystroke.
const watchMacFormula=(()=>{
  if(!desktop||window.__rillMac!==true||!CSS.supports('width','1cqi')||
     typeof ResizeObserver==='undefined')return ()=>{};
  const watched=new WeakMap(),dirty=new Set();
  // A cold first layout can still use the system math font. Start the
  // bundled face only on actual MathML, before WebKit needs to lay it out.
  // Keep typing and scrolling synchronous, but never cache fallback widths.
  let started=false,loading;
  function prepareFont(){
    if(started||!document.fonts)return;
    started=true;
    loading=document.fonts.load('18px "Latin Modern Math"').catch(()=>[]).then(()=>{
      loading=null;
      if(dirty.size)requestAnimationFrame(fit);
    });
  }
  const observer=new ResizeObserver(entries=>{for(const entry of entries)queue(entry.target)});
  // Fit newly typed TeX before its first paint. Batch reads for mounted
  // blocks and complete all writes outside the resize delivery loop.
  function queue(box){
    if(!dirty.size&&!loading)requestAnimationFrame(fit);
    dirty.add(box);
  }
  function fit(){
    const updates=[];
    for(const box of dirty){
      const item=watched.get(box);
      if(!item||!box.isConnected||item.math.parentNode!==box){
        observer.unobserve(box);watched.delete(box);continue;
      }
      const {math}=item;
      if(!item.em&&box.scrollWidth<=box.clientWidth+1&&math.scrollWidth<=math.clientWidth+1)continue;
      const style=getComputedStyle(box);
      const width=box.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
      if(width<2)continue;
      if(!item.em){
        const size=parseFloat(getComputedStyle(math).fontSize);
        const natural=Math.max(math.scrollWidth,math.getBoundingClientRect().width);
        if(!size||natural<=width+1)continue;
        item.em=natural/size;
      }
      const body=parseFloat(style.fontSize);
      const compact=item.em*body>width;
      if(item.compact===compact)continue;
      item.compact=compact;
      updates.push({item,box,compact});
    }
    dirty.clear();
    for(const {item,box,compact} of updates){
      box.style.setProperty('--mac-tex-fit',(98/item.em).toFixed(5)+'cqi');
      box.classList.toggle('mac-tex-tight',compact);
    }
  }
  function watch(box){
    if(!box)return;
    const math=box.querySelector(':scope > math[display=block]');
    const old=watched.get(box);
    if(old?.math===math)return;
    if(old){
      observer.unobserve(box);watched.delete(box);
      box.style.removeProperty('--mac-tex-fit');
      box.classList.remove('mac-tex-tight');
    }
    if(!math)return;
    prepareFont();
    watched.set(box,{math});observer.observe(box);queue(box);
  }
  hooks.mount.push((node,b)=>{
    if(b.kind==='math'){
      watch(node);
      if(b.literal||state.raw||state.readOnly||!node.querySelector(':scope>math[display=block]')||
         !equationBounds(state.text.slice(b.start,b.end)))return;
      // Use the existing block click path for the TeX insertion point.
      // The control is also reachable by keyboard. No text node is added
      // to the equation, so range copies and read-aloud remain unchanged.
      const button=document.createElement('button');
      button.type='button';button.className='mac-tex-open';
      button.setAttribute('aria-label','编辑 LaTeX 公式');
      button.onmousedown=e=>e.preventDefault();
      node.append(button);
    }
    else if(!started&&b.html?.includes('<math')&&node.querySelector('math'))prepareFont();
  });
  return watch;
})();
