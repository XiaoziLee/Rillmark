// Keep the splitter keyboard-accessible and leave the editor room for
// table and math controls. An overlay on small screens needs no splitter.
function folderWidth(panel,resizeEditor){
  const splitter=document.createElement('div');
  splitter.id='workspace-size';
  splitter.tabIndex=0;
  splitter.setAttribute('role','separator');
  splitter.setAttribute('aria-label','调整文件夹宽度');
  splitter.setAttribute('aria-orientation','vertical');
  splitter.setAttribute('aria-controls',panel.id);
  splitter.setAttribute('aria-valuemin','224');
  splitter.title='拖动调整宽度，双击恢复默认';
  panel.append(splitter);
  const key='rillmark.folderWidth';
  let width=0,drag=null;
  try{width=Number(localStorage.getItem(key))||0}catch{}
  const max=()=>Math.min(580,Math.floor(innerWidth*.52));
  function update(){
    const size=width?Math.max(224,Math.min(max(),width)):0;
    if(size)document.body.style.setProperty('--chosen-folder-size',size+'px');
    else document.body.style.removeProperty('--chosen-folder-size');
    splitter.setAttribute('aria-valuemax',String(Math.max(224,max())));
    splitter.setAttribute('aria-valuenow',String(size||Math.round(Math.max(224,Math.min(312,innerWidth*.23)))));
    if(!panel.hidden)resizeEditor();
  }
  function set(value,save=true){
    width=value===0?0:Math.round(Math.max(224,Math.min(max(),value)));
    update();
    if(save)try{localStorage.setItem(key,String(width))}catch{}
  }
  splitter.onpointerdown=e=>{
    if(e.button!==0||drag)return;
    drag={id:e.pointerId,x:e.clientX,width,initial:panel.getBoundingClientRect().width};
    splitter.setPointerCapture(e.pointerId);
    document.body.classList.add('folder-resizing');
  };
  splitter.onpointermove=e=>{
    if(e.pointerId===drag?.id)set(drag.initial+e.clientX-drag.x,false);
  };
  splitter.onlostpointercapture=e=>{
    if(!drag||e.pointerId!==drag.id)return;
    drag=null;document.body.classList.remove('folder-resizing');set(width);
  };
  splitter.onpointercancel=()=>{if(drag)width=drag.width};
  splitter.ondblclick=()=>set(0);
  splitter.onkeydown=e=>{
    const step=e.shiftKey?40:10;
    const current=panel.getBoundingClientRect().width;
    const choices={ArrowLeft:current-step,ArrowRight:current+step,Home:224,End:max(),Enter:0};
    if(!(e.key in choices))return;
    e.preventDefault();e.stopPropagation();set(choices[e.key]);
  };
  window.addEventListener('resize',update);
  update();
}
