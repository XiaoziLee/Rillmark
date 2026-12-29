const documentZoom=(()=>{
  const stops=[50,60,70,80,90,100,110,125,150,175,200,225,250,300];
  const key='rillmark.documentZoom';
  let scale=100,gestures=true,wheel=0,when=0,pinch=0,ime=false;
  let larger,smaller,reset,gesture;
  try{
    const saved=JSON.parse(localStorage.getItem(key));
    if(stops.includes(saved?.percent))scale=saved.percent;
    if(typeof saved?.gestures==='boolean')gestures=saved.gestures;
  }catch{}
  paper.style.setProperty('--document-scale',String(scale/100));
  function nearest(value){
    return stops.reduce((best,item)=>Math.abs(item-value)<Math.abs(best-value)?item:best);
  }
  function persist(){
    try{
      localStorage.setItem(key,JSON.stringify({percent:scale,gestures}));
      return true;
    }catch{return false}
  }
  function refresh(){
    reset.textContent=scale+'%';
    reset.setAttribute('aria-label','恢复原始大小，当前 '+scale+'%');
    larger.disabled=scale===stops.at(-1);
    smaller.disabled=scale===stops[0];
    gesture.setAttribute('aria-pressed',String(gestures));
  }
  function change(next){
    if(!next||next===scale||composing||ime||pageBusy)return;
    const pane=scrollPane.getBoundingClientRect();
    const field=active?.field;
    const prior=field?.scrollTop,range=field?.scrollHeight-field?.clientHeight;
    const anchor=blocks.find(b=>{
      const rect=b.node.getBoundingClientRect();
      return rect.bottom>pane.top&&rect.top<pane.bottom;
    })?.node??field;
    const rect=anchor?.getBoundingClientRect(),dy=rect?.top-pane.top;
    const oldY=scrollPane.scrollTop;
    const previous=Math.max(1,scrollPane.scrollHeight-scrollPane.clientHeight);
    scale=next;
    paper.style.setProperty('--document-scale',String(scale/100));
    if(field)resize(field);
    flow.remeasure();
    if(oldY===0)scrollPane.scrollTop=0;
    else if(anchor?.isConnected){
      const changed=anchor.getBoundingClientRect();
      const target=dy<0&&rect.height?dy*changed.height/rect.height:dy;
      scrollPane.scrollTop+=changed.top-pane.top-target;
    }else scrollPane.scrollTop=oldY/previous*(scrollPane.scrollHeight-scrollPane.clientHeight);
    if(field&&range>0)field.scrollTop=prior/range*(field.scrollHeight-field.clientHeight);
    refresh();
    notify('文档缩放 '+scale+'%'+(persist()?'':' · 仅本次有效'));
  }
  function step(direction){change(stops[stops.indexOf(scale)+direction])}
  function mount(panel){
    const row=document.createElement('section');
    row.id='zoom-options';row.className='theme-options';
    row.setAttribute('role','group');row.setAttribute('aria-label','文档缩放');
    row.innerHTML='<span>文档缩放</span>'+
      '<button id="zoom-out" aria-label="缩小文档" title="缩小 (⌘ / Ctrl + −)">−</button>'+
      '<button id="zoom-reset" title="恢复 100% (⌘ / Ctrl + Shift + 0)"></button>'+
      '<button id="zoom-in" aria-label="放大文档" title="放大 (⌘ / Ctrl + +)">+</button>'+
      '<button id="zoom-gestures">⌘ / Ctrl + 滚轮及捏合</button>';
    [smaller,reset,larger,gesture]=row.querySelectorAll('button');
    if(desktop&&window.__rillMac===true){
      larger.title='放大 (⇧⌘=)';smaller.title='缩小 (⇧⌘-)';
    }
    larger.onclick=()=>step(1);
    smaller.onclick=()=>step(-1);
    reset.onclick=()=>change(100);
    gesture.onclick=()=>{
      gestures=!gestures;wheel=pinch=0;refresh();
      if(!persist())notify('缩放手势设置仅本次有效');
    };
    refresh();panel.append(row);
  }
  paper.addEventListener('compositionstart',()=>{ime=true},true);
  paper.addEventListener('compositionend',()=>{ime=false},true);
  resetHooks.push(()=>{ime=false;wheel=pinch=0});
  hooks.key.push((event,k,mod)=>{
    if(!mod||event.altKey||event.target.closest('dialog')||ime)return false;
    if(desktop&&window.__rillMac===true&&event.metaKey&&!event.shiftKey&&(k==='='||k==='-'))return false;
    const direction=k==='='||k==='+'?1:k==='-'||k==='_'?-1:0;
    // Unshifted Mod+0 already changes a heading back to a paragraph.
    if(!direction&&!(event.shiftKey&&(event.code==='Digit0'||k==='0'||k===')')))return false;
    event.preventDefault();
    if(direction)step(direction);else change(100);
    return true;
  });
  scrollPane.addEventListener('wheel',event=>{
    if(!gestures||!event.ctrlKey&&!event.metaKey||event.altKey||ime||pageBusy||event.defaultPrevented)return;
    event.preventDefault();
    if(pinch||!event.deltaY)return;
    const now=performance.now();
    if(now-when>180||Math.sign(wheel)!==Math.sign(event.deltaY))wheel=0;
    when=now;
    wheel+=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?100:1);
    if(Math.abs(wheel)<12)return;
    step(wheel<0?1:-1);
    wheel=0;
  },{passive:false});
  // Safari and native WebKit expose a cumulative pinch scale instead of
  // the Ctrl-wheel events emitted by Chromium trackpads.
  scrollPane.addEventListener('gesturestart',event=>{
    if(!gestures||ime||pageBusy)return;
    event.preventDefault();pinch=scale;
  },{passive:false});
  scrollPane.addEventListener('gesturechange',event=>{
    if(!pinch||!Number.isFinite(event.scale)||event.scale<=0)return;
    event.preventDefault();change(nearest(pinch*event.scale));
  },{passive:false});
  scrollPane.addEventListener('gestureend',event=>{
    if(pinch)event.preventDefault();
    pinch=0;
  },{passive:false});
  return {mount,nearest};
})();
