// Keep document fields, file handles, command strings and reference documents
// out of presets. Only HTML may opt in to storing literal template source.
function layoutPresets(kind,keys,valid,optional={}){
  const fields=Object.keys(keys);
  return exportPresetBook(kind,(format,values)=>
      format===kind&&values&&typeof values==='object'&&!Array.isArray(values)&&
      fields.every(name=>Object.hasOwn(values,name))&&Object.keys(values).every(name=>
        fields.includes(name)||Object.hasOwn(optional,name)&&optional[name](values[name]))&&valid(values));
}

// The chooser and each settings form use the same format allowlist. Re-read
// the storage snapshot before loading a menu item, never restore by name.
function exportPresetBook(kind,valid) {
  const key='rillmark.'+kind+'-presets.v1',limit=16;
  const validName=s=>typeof s==='string'&&s.trim()===s&&s.length>0&&s.length<=40&&!/[\x00-\x1f\x7f]/.test(s);
  const canonical=s=>s.normalize('NFC').toLowerCase();
  function parse(data) {
    if (!data||data.length>32768) return [];
    let rows;
    try {rows=JSON.parse(data);} catch {return [];}
    if (!Array.isArray(rows)) return [];
    const names=new Set();
    return rows.slice(0,limit).filter(row=>{
      if (!row||!validName(row.name)||!valid(row.format,row.settings)||
          Object.keys(row).length!==3||names.has(canonical(row.name))) return false;
      names.add(canonical(row.name));
      return true;
    });
  }
  function snapshot(){
    const raw=localStorage.getItem(key);
    return {raw,items:parse(raw)};
  }
  function attach(form,read,apply){
    const restore=kind==='pandoc'?apply:(_,values)=>apply(values);
    return exportPresets(form,{read,restore,valid},{key,kind,limit,validName,canonical,snapshot});
  }
  return {kind,snapshot,attach};
}

function exportPresets(form,options,{key,kind,limit,validName,canonical,snapshot}) {
  const pandoc=kind==='pandoc';
  const panel=document.createElement('details');
  panel.className='convert-presets';
  panel.innerHTML=`<summary>导出预设</summary>
    <div class="preset-list" role="group" aria-label="自定义预设"></div>
    <div class="preset-name">
      <input type="text" maxlength="40" aria-label="预设名称" placeholder="输入预设名称" autocomplete="off">
      <button type="button" data-preset="add">新增</button>
    </div>
    <div class="preset-actions">
      <button type="button" data-preset="rename">改名</button>
      <button type="button" data-preset="update">更新设置</button>
      <button type="button" data-preset="up">上移</button>
      <button type="button" data-preset="down">下移</button>
      <button type="button" data-preset="remove">删除</button>
    </div>
    <button type="button" data-preset="reset">恢复当前格式默认值</button>
    <p aria-live="polite"></p>`;
  if(pandoc)form.querySelector('.convert-options').before(panel);
  else{
    form.querySelector('h3').after(panel);
    panel.querySelector('[data-preset=reset]').hidden=true;
  }
  const format=pandoc?form.elements.format:{value:kind},name=panel.querySelector('input');
  const summary=panel.querySelector('summary'),list=panel.querySelector('.preset-list');
  const actions=panel.querySelector('.preset-actions'),status=panel.querySelector('p');
  const control=id=>panel.querySelector('[data-preset="'+id+'"]');
  let items=[],selected=-1,pendingDelete=false,raw=null;
  function readStorage() {
    ({raw,items}=snapshot());
  }
  function report(message) {
    pendingDelete=false;
    control('remove').textContent='删除';
    status.textContent=message;
  }
  function render(index,message) {
    selected=index;
    name.value=items[index]?.name??'';
    actions.hidden=index<0;
    control('up').disabled=index<=0;
    control('down').disabled=index<0||index===items.length-1;
    summary.textContent=items.length?'导出预设 · '+items.length:'导出预设';
    list.replaceChildren();
    for (const [i,item] of items.entries()) {
      const button=document.createElement('button');
      button.type='button';
      button.textContent=item.name;
      button.title=item.name+' · '+item.format.toUpperCase();
      button.setAttribute('aria-pressed',String(i===selected));
      button.onclick=()=>{
        const note=options.restore(item.format,item.settings);
        render(i,note||'已载入选项。更新设置会保存当前格式及选项。');
        list.children[i].focus();
      };
      list.append(button);
    }
    report(message);
  }
  function store(next,index,message) {
    try {
      if (localStorage.getItem(key)!==raw) {
        readStorage();
        return render(-1,'预设已在其他窗口更新，请重新选择。');
      }
      const data=JSON.stringify(next);
      // The reader rejects larger snapshots. Never replace a working list
      // by one that we could no longer read on the next open.
      if(data.length>32768)return report('预设内容总长度超过上限。请缩短模板或减少预设。原有预设不变。');
      localStorage.setItem(key,data);
      raw=data;
      items=next;
      render(index,message);
    } catch {report('无法写入本机预设，仍可使用当前选项导出。');}
  }
  function change(action) {
    if (action==='reset') {
      if(!pandoc)return;
      options.restore(format.value,{});
      return render(-1,'已恢复当前格式的默认值，已存预设不变。');
    }
    const next=items.slice(),i=selected;
    if (i<0&&action!=='add') return;
    if (action==='remove') {
      if (!pendingDelete) {
        report('再次点击确认删除所选预设。');
        control('remove').textContent='确认删除';
        pendingDelete=true;
        return;
      }
      next.splice(i,1);
      return store(next,-1,'已删除，当前导出选项不变。');
    }
    if (action==='up'||action==='down') {
      const target=i+(action==='up'?-1:1);
      if (next[target]) {
        [next[i],next[target]]=[next[target],next[i]];
        store(next,target,'已调整预设顺序。');
      }
      return;
    }
    if (action==='add'&&next.length>=limit) return report('最多可保存 16 项预设。');
    const label=action==='update'?items[i].name:name.value.trim();
    if (!validName(label)) return report('请输入 1 至 40 个字符的名称。');
    if (next.some((item,j)=>(action==='add'||j!==i)&&canonical(item.name)===canonical(label)))
      return report('已有同名预设，请换一个名称。');
    if (action==='rename') {
      next[i]={...next[i],name:label};
      return store(next,i,'已修改预设名称。');
    }
    if (!form.reportValidity()) return report('请先检查当前选项。');
    const item={name:label,format:format.value,settings:options.read()};
    if (!options.valid(item.format,item.settings)) return report('请先检查当前选项。');
    const index=action==='add'?next.length:i;
    next[index]=item;
    if(kind==='html'&&item.settings.template)return store(next,index,'已保存排版选项与模板原文，不含文稿字段的展开结果。');
    store(next,index,pandoc?'已保存当前格式与选项。参考文稿需在导出时重新选择。':'已保存排版选项，不含文稿信息。');
  }
  for (const button of panel.querySelectorAll('[data-preset]'))
    button.onclick=()=>change(button.dataset.preset);
  form.addEventListener('input',()=>report(''));
  name.onkeydown=e=>{
    if (e.key==='Enter'&&!e.isComposing) {
      e.preventDefault();
      change(selected<0?'add':'rename');
    }
  };
  try {readStorage();} catch {control('add').disabled=true;}
  const note=kind==='html'?'默认只保存排版选项。点击名称会载入该预设的选项并替换模板。':'预设只保存格式和选项。点击名称即可载入。';
  render(-1,control('add').disabled?'当前无法使用本地存储。':note);
  return request=>{
    if(!request||request.kind!==kind)return;
    panel.open=true;
    if(request.index===-1){name.focus();return}
    if(request.raw!==raw||!items[request.index]){
      report('预设已在其他窗口更新，请重新选择。');
      summary.focus();
      return;
    }
    list.children[request.index].click();
  };
}
