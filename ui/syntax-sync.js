// A storage event only offers a reflow. Keep the current renderer, editing
// surface and undo history untouched until the reader opts in.
function syntaxSync(panel){
  const prefix='rillmark.syntax.',options=new Map();
  const notice=document.createElement('aside');
  notice.id='syntax-notice';notice.hidden=true;
  notice.setAttribute('aria-label','Markdown 设置已更新');
  notice.innerHTML='<div role="status"></div><button id="syntax-later">稍后</button>'+
    '<button id="syntax-apply">应用并重排</button>';
  const [label,later,apply]=notice.children;
  const review=document.createElement('button');
  review.id='syntax-review';review.type='button';review.hidden=review.disabled=true;
  panel.prepend(review);document.body.append(notice);
  const current=row=>syntaxFeatures[row.key];
  const set=(row,value)=>{
    syntaxFeatures[row.key]=value;
    row.choice.setAttribute('aria-pressed',String(value));
  };
  const read=row=>{
    const stored=localStorage.getItem(prefix+row.key);
    return stored===null?row.initial:stored==='1';
  };
  function register(key,label,initial,choice){
    const row={key,label,initial,choice,seen:initial};
    options.set(key,row);
    try{row.seen=read(row)}catch{}
    set(row,row.seen);
  }
  function differences(){
    return Array.from(options.values()).filter(row=>row.pending!==undefined);
  }
  let signature;
  function refresh(){
    const changed=differences();
    const stamp=changed.map(row=>row.key+Number(row.pending)).join(',');
    if(stamp===signature)return;
    signature=stamp;
    review.disabled=review.hidden=notice.hidden=!stamp;
    $('#view').toggleAttribute('data-syntax-pending',!!stamp);
    if(!stamp)return;
    const names=changed.map(row=>row.label);
    review.textContent='应用其他窗口的设置并重排（'+names.length+'）';
    label.textContent='其他窗口已更新'+names.slice(0,2).join('、')+(names.length>2?'等 '+names.length+' 项':'');
    review.title=notice.title=names.join('、');
  }
  function check(){
    // Read the latest values, including removals. An old queued event
    // must never overwrite a newer choice made in this window.
    try{
      const snapshot=Array.from(options.values(),row=>[row,read(row)]);
      for(const [row,value] of snapshot){
        if(value===row.seen)continue;
        row.seen=value;
        row.pending=value===current(row)?undefined:value;
      }
    }catch{return false}
    refresh();
    return true;
  }
  function checkpoint(){
    if(state.large)pageHistory.checkpoint();else ordinaryHistory.checkpoint();
  }
  function toggle(key){
    const row=options.get(key),next=!current(row);
    set(row,next);row.pending=undefined;
    try{localStorage.setItem(prefix+key,next?'1':'0');row.seen=next}
    catch{notify('这次设置仅在本次使用期间有效')}
    checkpoint();refresh();
  }
  function reflow(){
    if(!check())return notify('无法读取设置，请稍后重试');
    if(!signature)return;
    if(composing||switching||pageBusy||pendingSave||document.querySelector('dialog[open],#find-panel,#page-search'))
      return notify('请先完成组词、查找或保存，再重排');
    const field=active?.field,range=getSelection();
    if(active&&!field||streamSelection.current||$('#stream-grid-selection')||
       !field&&range&&!range.isCollapsed&&paper.contains(range.anchorNode))
      return notify('请先完成当前块的编辑或跨段选择');
    const start=active?.start??0,[a,b]=selection(),direction=field?.selectionDirection;
    const top=scrollPane.scrollTop,pane=scrollPane.getBoundingClientRect();
    // Keep a visible edit at its screen position even when earlier rows
    // change height. If the reader scrolled away, anchor the visible text.
    const focused=field?.getBoundingClientRect();
    const anchor=!state.raw&&(focused&&focused.bottom>pane.top&&focused.top<pane.bottom?
      active.block:blocks.find(block=>block.node.getBoundingClientRect().bottom>pane.top));
    const y=anchor&&anchor.node.getBoundingClientRect().top;
    checkpoint();
    for(const row of differences()){
      set(row,row.pending);
      row.pending=undefined;
    }
    refresh();
    clearMathCache();
    if(!state.raw){
      if(field){
        draw(start+a,start+b,{still:true,keepRange:true,direction});
        editCommands.orient(direction);
      }else draw();
      const next=anchor&&blocks.find(block=>block.start===anchor.start);
      if(next)scrollPane.scrollTop+=next.node.getBoundingClientRect().top-y;
      else scrollPane.scrollTop=top;
    }
    monoEmoji.refresh();
    notify(state.raw?'已应用设置，返回排版视图后生效':'已应用 Markdown 设置并重排');
  }
  notice.onmousedown=event=>event.preventDefault();
  later.onclick=()=>{notice.hidden=true;notify('可在「视图」中应用设置')};
  apply.onclick=review.onclick=reflow;
  window.addEventListener('storage',event=>{
    if(event.key==null||event.key.startsWith(prefix))check();
  });
  window.addEventListener('focus',check);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)check()});
  return {register,toggle};
}
