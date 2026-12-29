// Line numbers are a screen overlay outside the editable document. They
// never enter the selection, Markdown, clipboard or printable DOM.
const sourceLines=(()=>{
  let layer,mirror,frame=0,timer,watch,tree,geometry;
  function clear(){
    clearTimeout(timer);timer=null;cancelAnimationFrame(frame);frame=0;
    watch?.disconnect();tree?.disconnect();
    layer?.remove();mirror?.remove();
    layer=mirror=geometry=null;
    streamLineNumbers.reset();
    paper.classList.remove('numbered-source');
  }
  // Store offsets, not a DOM node per line. A large plain textarea often has
  // no soft wraps at all. In that case geometry follows from its line box.
  function starts(text){
    let count=1;
    for(let at=text.indexOf('\n');at>=0;at=text.indexOf('\n',at+1))count++;
    const rows=new Uint32Array(count);
    for(let i=1,at=0;i<count;i++){
      at=text.indexOf('\n',at)+1;rows[i]=at;
    }
    return rows;
  }
  function lowerBound(size,before){
    let lo=0,hi=size;
    while(lo<hi){
      const mid=(lo+hi)>>>1;
      if(before(mid))lo=mid+1;else hi=mid;
    }
    return lo;
  }
  function measure(field,text,style,height){
    const width=field.clientWidth;
    const key=[width,style.font,style.letterSpacing,style.whiteSpace,style.wordBreak,
      style.overflowWrap,style.tabSize,height,field.scrollHeight].join('|');
    if(geometry?.text===text&&geometry.key===key)return geometry;
    const rows=geometry?.text===text?geometry.rows:starts(text);
    const linear=field.scrollHeight<=Math.round(rows.length*height)+1;
    let y=i=>i*height;
    if(!linear){
      if(!mirror){
        mirror=document.createElement('div');
        mirror.setAttribute('aria-hidden','true');
        Object.assign(mirror.style,{position:'fixed',top:'0',left:'0',visibility:'hidden',
          pointerEvents:'none',userSelect:'none',contain:'layout style'});
        document.body.append(mirror);
      }
      Object.assign(mirror.style,{width:width+'px',font:style.font,lineHeight:style.lineHeight,
        letterSpacing:style.letterSpacing,whiteSpace:style.whiteSpace,overflowWrap:style.overflowWrap,
        wordBreak:style.wordBreak,tabSize:style.tabSize,direction:style.direction});
      // The final empty line also needs a measurable box.
      mirror.textContent=text+'\u200b';
      const node=mirror.firstChild,range=document.createRange();
      const top=i=>{
        const at=rows[i];
        range.setStart(node,at);range.setEnd(node,at+1);
        return range.getBoundingClientRect().top;
      };
      const first=top(0);
      y=i=>top(i)-first;
    }else if(mirror){mirror.remove();mirror=null}
    geometry={key,text,rows,y};
    return geometry;
  }
  function label(target,number,y,height,current){
    const row=document.createElement('span');
    row.style.top=y+'px';row.style.lineHeight=height+'px';
    row.textContent=String(number);
    if(number>=1000000)row.style.fontSize=(number>=100000000?8:10)+'px';
    if(current)row.className='current';
    target.append(row);
  }
  function drawField(target,field,view){
    const r=field.getBoundingClientRect(),text=field.value;
    const style=getComputedStyle(field),height=parseFloat(style.lineHeight);
    const clipTop=Math.max(view.top,r.top),clipBottom=Math.min(view.bottom,r.bottom);
    const base=r.top-field.scrollTop;
    if(clipTop>=clipBottom||height<=0)return;
    const {rows,y}=measure(field,text,style,height);
    const at=field.selectionDirection==='backward'?field.selectionStart:field.selectionEnd;
    const current=lowerBound(rows.length,i=>rows[i]<=at)-1;
    const first=lowerBound(rows.length,i=>base+y(i)+height<=clipTop);
    const stop=Math.min(rows.length,first+Math.ceil((clipBottom-clipTop)/height)+3);
    for(let i=first;i<stop;i++){
      const top=base+y(i);
      if(top>=clipBottom)break;
      if(top+height/2>=clipTop&&top+height/2<clipBottom)
        label(target,i+1,top-view.top,height,i===current);
    }
  }
  function paint(){
    frame=0;
    if(!layer||!state.raw)return;
    if(composing){layer.hidden=true;return}
    const view=scrollPane.getBoundingClientRect(),rect=paper.getBoundingClientRect();
    const target=document.createDocumentFragment();
    const field=active?.field;
    if(state.large)streamLineNumbers.render(target,view,schedule,{starts,lowerBound,measure,label});
    else if(field?.id==='raw'&&field.isConnected)drawField(target,field,view);
    layer.hidden=!target.childNodes.length;
    Object.assign(layer.style,{top:view.top+'px',left:(rect.left-65)+'px',height:view.height+'px'});
    layer.replaceChildren(target);
  }
  function schedule(){
    if(layer&&!frame&&!timer)frame=requestAnimationFrame(paint);
  }
  function refresh(){
    if(!state.raw){if(layer)clear();return}
    if(!layer){
      layer=document.createElement('div');
      layer.id='source-lines';layer.setAttribute('aria-hidden','true');layer.hidden=true;
      paper.classList.add('numbered-source');
      document.body.append(layer);
      watch??=new ResizeObserver(schedule);
      watch.observe(scrollPane);
      // The stream's ResizeObserver rewrites the virtual paper height
      // during measurement. Observe mounted runs through mutations instead.
      if(!state.large)watch.observe(paper);
      tree??=new MutationObserver(schedule);tree.observe(paper,{childList:true,subtree:true,attributes:true,attributeFilter:['style']});
    }
    if(!state.large&&state.text.length>100000&&geometry?.text!==state.text){
      // Keep large mirror creation off the input path during rapid typing.
      layer.hidden=true;
      clearTimeout(timer);cancelAnimationFrame(frame);frame=0;
      timer=setTimeout(()=>{timer=null;schedule()},90);
    }else{
      clearTimeout(timer);timer=null;
      schedule();
    }
  }
  hooks.status.push(refresh);
  hooks.start.push(()=>{
    pageReset.push(clear);
    scrollPane.addEventListener('scroll',schedule,{capture:true,passive:true});
    window.addEventListener('resize',schedule);
    document.addEventListener('selectionchange',schedule);
    for(const event of ['compositionstart','compositionend','input','keyup','click'])
      paper.addEventListener(event,schedule,true);
    document.fonts?.addEventListener('loadingdone',()=>{geometry=null;schedule()});
  });
  return {starts,lowerBound};
})();
