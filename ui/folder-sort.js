function folderSort(panel,changed){
  const row=document.createElement('div');
  row.id='workspace-order';
  row.innerHTML='<select aria-label="文件排序"><option value="natural">自然排序</option><option value="name">名称</option><option value="modified">修改时间</option></select><button aria-label="降序" title="升序 / 降序">↑</button><button aria-label="文件夹优先" title="文件夹优先 / 混合排序">目录优先</button>';
  const select=row.querySelector('select'),[direction,group]=row.querySelectorAll('button');
  if(desktop)select.append(new Option('创建时间','created'));
  const key='rillmark.folderSort';
  let descending=false,first=true;
  try{
    const saved=JSON.parse(localStorage.getItem(key));
    if(saved){
      if([...select.options].some(opt=>opt.value===saved.by))select.value=saved.by;
      descending=saved.descending===true;
      first=saved.first!==false;
    }
  }catch{}
  function refresh(save=true){
    direction.textContent=descending?'↓':'↑';
    direction.setAttribute('aria-pressed',String(descending));
    group.setAttribute('aria-pressed',String(first));
    group.textContent=first?'目录优先':'混排';
    if(save){
      try{localStorage.setItem(key,JSON.stringify({by:select.value,descending,first}))}catch{}
      changed();
    }
  }
  select.onchange=()=>{descending=['created','modified'].includes(select.value);refresh()};
  direction.onclick=()=>{descending=!descending;refresh()};
  group.onclick=()=>{first=!first;refresh()};
  row.addEventListener('keydown',e=>{if(e.key.startsWith('Arrow'))e.stopPropagation()});
  refresh(false);panel.append(row);
  const natural=new Intl.Collator(undefined,{sensitivity:'base',numeric:true});
  const name=new Intl.Collator(undefined,{sensitivity:'base'});
  function compare(a,b){
    if(first&&a.folder!==b.folder)return a.folder?-1:1;
    const by=select.value;
    let result;
    if(by==='modified'||by==='created'){
      const x=a[by],y=b[by];
      if((x==null)!==(y==null))return x==null?1:-1;
      result=(x??0)-(y??0);
    }else result=(by==='name'?name:natural).compare(a.name,b.name);
    return result?(descending?-result:result):natural.compare(a.name,b.name);
  }
  function date(item){
    const by=select.value;
    if(by!=='modified'&&by!=='created')return '';
    if(item[by]==null)return '日期未知';
    return new Date(item[by]).toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'});
  }
  return {row,compare,date,group};
}
