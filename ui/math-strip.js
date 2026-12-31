// Remember only the view of this mounted paragraph. A repeated equation
// in another position must never inherit a neighbouring strip's scroll.
const watchMacMathStrip=(()=>{
  if(!desktop||window.__rillMac!==true||typeof ResizeObserver==='undefined')return ()=>{};
  const views=new WeakMap(),mounted=new WeakSet();
  function edge(box){
    const remaining=box.scrollWidth-box.clientWidth-box.scrollLeft;
    box.classList.toggle('mac-pan-start',box.scrollLeft>1);
    box.classList.toggle('mac-pan-end',remaining>1);
  }
  function slot(block,box){
    return Array.prototype.indexOf.call(block.querySelectorAll('.mac-math-strip'),box);
  }
  function remember(){
    edge(this);
    const block=this.closest('.block');
    if(!block||!this.isConnected||!this.firstElementChild)return;
    let memory=views.get(block);
    if(!memory)views.set(block,memory=new Map());
    const index=slot(block,this);
    if(!this.scrollLeft)memory.delete(index);
    else memory.set(index,{x:this.scrollLeft,html:sourceMathHTML(this.querySelector('math'))});
  }
  function fit(box){
    if(!box.isConnected||!box.firstElementChild){
      observer.unobserve(box);
      if(box.firstElementChild)observer.unobserve(box.firstElementChild);
      return;
    }
    if(box.scrollWidth>box.clientWidth+1){
      const caret=box.querySelector('.inline-caret');
      if(caret){
        const x=caret.getBoundingClientRect().left,r=box.getBoundingClientRect();
        if(x<r.left||x>r.right-2)box.scrollLeft+=x-r.left-r.width/2;
      }else if(!mounted.has(box)){
        const block=box.closest('.block'),memory=views.get(block);
        const saved=memory?.get(slot(block,box));
        if(saved&&saved.html===sourceMathHTML(box.querySelector('math')))box.scrollLeft=saved.x;
      }
    }
    mounted.add(box);edge(box);
  }
  // Observe both dimensions. A font load can change the expression's
  // intrinsic width without changing its already constrained viewport.
  const observer=new ResizeObserver(entries=>{
    const dirty=new Set();
    for(const {target} of entries){
      const box=target.closest('.mac-math-strip');
      if(box)dirty.add(box);
      else observer.unobserve(target);
    }
    dirty.forEach(fit);
  });
  // WebKit sometimes routes both mouse events to the scroller after
  // momentum ends and emits no click at all. Only a stationary down/up
  // on the same painted equation is a tap. Leave drags, punctuation,
  // table cells and already projected paragraphs to their own handlers.
  function stripTap(box){
    let press;
    box.addEventListener('pointerdown',e=>{
      press=null;
      if(e.target!==box||e.pointerType!=='mouse'||e.button||e.shiftKey||e.altKey||e.ctrlKey||e.metaKey||
         box.closest('.editing,td,th,a')||box.scrollWidth<=box.clientWidth)return;
      const math=hitMacInline(box,e.clientX,e.clientY);
      if(math)press={math,id:e.pointerId,x:e.clientX,y:e.clientY,pan:box.scrollLeft};
    });
    box.addEventListener('pointercancel',()=>{press=null});
    box.addEventListener('pointerup',e=>{
      const down=press;press=null;
      if(!down||e.defaultPrevented||down.id!==e.pointerId||down.pan!==box.scrollLeft||
         Math.hypot(e.clientX-down.x,e.clientY-down.y)>3||!box.isConnected||
         composing||switching||pageBusy||!getSelection().isCollapsed||
         hitMacInline(e.target,e.clientX,e.clientY)!==down.math)return;
      const node=box.closest('.block');
      const block=node&&blocks.find(b=>b.node===node);
      if(block&&block!==active?.block)pickMacInline(e,block);
    });
  }
  function watch(box){
    watchMacRules(box);
    stripTap(box);
    box.addEventListener('scroll',remember,{passive:true});
    observer.observe(box);observer.observe(box.firstElementChild);
  }
  // Moving an inline caret between punctuation marks need not resize
  // either observed box. Refit just its strip without adding listeners.
  watch.reveal=fit;
  return watch;
})();
