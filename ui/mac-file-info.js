function macFileInfo(info){
  if(!desktop||window.__rillMac!==true||documentId!==info.documentId||switching||pageBusy||
    composing||document.querySelector('dialog[open]')||streamInput.hold())return;
  const box=document.createElement('dialog');
  box.id='mac-file-info';box.setAttribute('aria-labelledby','mac-info-title');
  box.innerHTML='<h2 id="mac-info-title">文稿信息</h2><h3></h3><dl></dl>'+
    '<footer><button type="button">字数统计</button><button type="button" autofocus>完成</button></footer>';
  box.querySelector('h3').textContent=state.name;
  const row=(key,value)=>{
    const dt=document.createElement('dt'),dd=document.createElement('dd');
    dt.textContent=key;dd.textContent=value;box.querySelector('dl').append(dt,dd);
  };
  const saved=Number.isSafeInteger(info.size)&&info.size>=0;
  row('文稿状态',fileInfo.recovered?'恢复副本':fileInfo.imported?'导入副本':!info.hasPath?'尚未保存':
      !saved?'原文件已移动或修改':dirty?'有未保存的修改':'已保存');
  if(saved){
    row('磁盘大小',info.size.toLocaleString('zh-CN')+' 字节');
    row('文件编码',info.bom?'UTF-8（带 BOM）':'UTF-8');
    for(const [field,label] of [['created','创建时间'],['modified','修改时间']])
      if(Number.isFinite(info[field]))row(label,new Date(info[field]).toLocaleString('zh-CN',{hour12:false}));
  }
  if(!state.large){
    const raw=serialized();
    if(!saved||dirty)row('编辑区大小',new TextEncoder().encode(raw).length.toLocaleString('zh-CN')+' 字节');
    const endings=new Set();
    for(const [text] of raw.matchAll(/\r\n?|\n/g)){
      endings.add(text==='\r\n'?'CRLF':text==='\r'?'CR':'LF');
      if(endings.size===3)break;
    }
    row('换行符',endings.size>1?'混合（'+[...endings].join('、')+'）':[...endings][0]??'无');
  }else row('编辑模式','大文稿连续编辑');
  row('当前视图',state.readOnly?'只读':state.raw?'源码':'排版');
  const owner=fileInfo,focus=document.activeElement;
  function close(){
    if(!box.isConnected)return;
    box.close();box.remove();
    if(owner===fileInfo&&focus?.isConnected)focus.focus({preventScroll:true});
  }
  box.oncancel=e=>{e.preventDefault();close()};
  const [stats,done]=box.querySelectorAll('button');
  done.onclick=close;
  stats.onclick=()=>{close();if(fileInfo===owner)$('#count').click()};
  document.body.append(box);box.showModal();
}
resetHooks.push(()=>$('#mac-file-info')?.remove());
