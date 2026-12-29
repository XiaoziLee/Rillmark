// The menu belongs to this projection. Replacing a block also discards the
// popup, so a previous document's actions cannot target a new file.
function diagramContext(panel,select,run){
  panel.tabIndex=0;
  panel.setAttribute('aria-haspopup','dialog');
  panel.setAttribute('aria-label','图表预览，Shift+F10 打开图片操作');
  function open(event){
    if(composing||switching||pageBusy||select.disabled||document.querySelector('dialog[open]'))return;
    event.preventDefault();event.stopPropagation();
    const box=document.createElement('dialog');
    box.className='diagram-menu';
    box.setAttribute('aria-label','图表图片操作');
    const location=panel.getBoundingClientRect();
    const x=event.clientX||location.left+12,y=event.clientY||Math.max(12,location.top+12);
    const close=()=>{
      if(box.open)box.close();
      box.remove();
    };
    const buttons=[];
    for(const [format,label] of [['copy','复制图片'],['svg','另存为 SVG…'],['png','另存为 PNG…'],['jpeg','另存为 JPG…']]){
      const button=document.createElement('button');
      button.type='button';button.textContent=label;
      button.onclick=e=>{
        e.stopPropagation();
        if(!box.isConnected||!box.open)return;
        close();
        run(format);
      };
      box.append(button);
      buttons.push(button);
    }
    box.onclick=e=>e.stopPropagation();
    box.onpointerdown=e=>{if(e.target===box){e.preventDefault();close()}};
    box.oncancel=e=>{e.preventDefault();close()};
    box.onkeydown=e=>{
      e.stopPropagation();
      if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return;
      e.preventDefault();
      const n=buttons.length,i=buttons.indexOf(document.activeElement);
      buttons[e.key==='Home'?0:e.key==='End'?n-1:(i+(e.key==='ArrowUp'?-1:1)+n)%n].focus();
    };
    panel.append(box);box.showModal();
    box.style.left=Math.max(6,Math.min(innerWidth-box.offsetWidth-6,x))+'px';
    box.style.top=Math.max(6,Math.min(innerHeight-box.offsetHeight-6,y))+'px';
  }
  panel.oncontextmenu=select.oncontextmenu=open;
  panel.onkeydown=select.onkeydown=e=>{
    if(e.key==='ContextMenu'||(e.key==='F10'&&e.shiftKey))open(e);
  };
}
