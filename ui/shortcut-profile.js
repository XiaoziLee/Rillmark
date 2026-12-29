// Portable settings only. Use pairs to reject duplicate IDs before writing
// anything, and check the entire map so swapping two bindings is atomic.
let shortcutFileSerial=0;
function shortcutProfile({box,defaults,names,draft,problem,selected,apply}){
  if(box.querySelector('#shortcut-profile'))return;
  const limit=16384;
  const pane=document.createElement('section');
  pane.id='shortcut-profile';
  pane.innerHTML='<strong id="shortcut-profile-title">键位配置</strong>'+
    '<small>每行一对命令和键位。Mod 表示 ⌘ 或 Ctrl，空字符串取消绑定。省略的命令恢复默认。</small>'+
    '<label>JSON 配置<textarea wrap="off" spellcheck="false" autocapitalize="off"></textarea></label>'+
    '<output role="status"></output>'+
    '<div><button>全选</button><button>复制配置</button><button>打开文件…</button><button>导出 JSON…</button></div>'+
    '<div><button>返回</button><button>载入配置</button></div>';
  const field=pane.querySelector('textarea'),note=pane.querySelector('output');
  const [all,copy,browse,saveFile,back,load]=pane.querySelectorAll('button');
  const trigger=document.activeElement;
  const info=()=>{note.textContent='当前命令 '+names.get(selected)+' · '+selected};
  const format=map=>'[\n'+Array.from(map,row=>'  '+JSON.stringify(row)).join(',\n')+'\n]';
  field.value=format(draft);
  let revision=0,marked=false;
  // The profile has its own field, outside the document IME handlers.
  // A file read started before composition must not replace a candidate,
  // even when the first input event has not arrived yet.
  field.addEventListener('compositionstart',()=>{marked=true;revision++});
  field.addEventListener('compositionend',()=>{marked=false});
  field.oninput=()=>{revision++;field.removeAttribute('aria-invalid');info()};
  field.onkeydown=e=>{
    if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)&&!e.defaultPrevented&&!marked&&!shortcutTextInput(e)){
      e.preventDefault();e.stopPropagation();load.click();
    }
  };
  const select=()=>{field.focus();field.select()};
  all.onclick=select;
  copy.onclick=()=>{select();copyAs('markdown',field.value)};
  browse.onclick=()=>{
    const picker=document.createElement('input');
    picker.type='file';picker.accept='.json,application/json';
    const version=++revision;
    const current=()=>pane.isConnected&&version===revision;
    picker.onchange=async()=>{
      const file=picker.files?.[0];
      if(!current()||!file)return;
      if(!/\.json$/i.test(file.name)||!file.size||file.size>limit)
        return void (note.textContent='请选择不超过 16 KiB 的非空 JSON 文件');
      note.textContent='正在读取键位配置…';
      let value;
      try{
        const data=await file.arrayBuffer();
        if(!current())return;
        if(data.byteLength!==file.size)throw Error();
        value=new TextDecoder('utf-8',{fatal:true}).decode(data);
      }catch{
        if(current())note.textContent='读取失败，请选择完整的 UTF-8 文件';
        return;
      }
      if(validate(value,reason=>{note.textContent=reason})){
        field.value=value;field.removeAttribute('aria-invalid');field.focus();field.setSelectionRange(0,0);
        note.textContent='已打开 '+file.name+'，检查后点「载入配置」';
      }
    };
    picker.click();
  };
  const escape=event=>{event.preventDefault();if(!marked)close()};
  function close(){
    box.removeEventListener('cancel',escape);
    pane.remove();box.setAttribute('aria-labelledby','shortcut-title');
    if(box.contains(trigger))trigger.focus();
  }
  back.onclick=close;
  function validate(raw,fail){
    if(raw.length>limit)return fail('配置过长，最多 16,384 个字符');
    let rows;
    try{rows=JSON.parse(raw)}catch{return fail('JSON 格式错误，请检查引号、逗号和方括号')}
    if(!Array.isArray(rows)||rows.length>defaults.size)return fail('请使用命令和键位组成的数组，每条命令只写一次');
    const values=new Map(defaults),seen=new Set();
    for(const [i,row] of rows.entries()){
      if(!Array.isArray(row)||row.length!==2||!names.has(row[0])||typeof row[1]!=='string')
        return fail('第 '+(i+1)+' 项命令或键位格式无效');
      const [id,chord]=row;
      if(seen.has(id))return fail('「'+names.get(id)+'」出现了两次');
      seen.add(id);values.set(id,chord);
    }
    for(const [id,chord] of values){
      const issue=problem(values,id,chord);
      if(issue)return fail('「'+names.get(id)+'」'+issue);
    }
    return values;
  }
  const checked=()=>!marked&&validate(field.value,message=>{
    note.textContent=message;field.setAttribute('aria-invalid','true');field.focus();
  });
  saveFile.onclick=()=>{
    const values=checked();
    if(!values)return;
    if(desktop){
      const id=++shortcutFileSerial,at=revision;
      saveFile.disabled=true;
      note.textContent='请选择新的 JSON 文件名';
      pane.exportResult=reply=>{
        if(reply.id!==id)return;
        saveFile.disabled=false;delete pane.exportResult;
        if(revision===at)note.textContent=reply.message;
      };
      try{send('exportShortcuts',{id,bindings:Array.from(values)})}
      catch{pane.exportResult({id,message:'无法打开保存面板'})}
      return;
    }
    const data=new Blob([format(values)+'\n'],{type:'application/json'});
    const link=document.createElement('a'),url=URL.createObjectURL(data);
    link.href=url;link.download='Rillmark-shortcuts.json';
    try{link.click();note.textContent='已请求下载键位配置，未更改当前设置'}
    finally{setTimeout(()=>URL.revokeObjectURL(url),30000)}
  };
  load.onclick=()=>{
    const values=checked();
    if(values){close();apply(values)}
  };
  box.append(pane);box.setAttribute('aria-labelledby','shortcut-profile-title');
  box.addEventListener('cancel',escape);
  info();field.focus();
  const at=field.value.indexOf(JSON.stringify(selected));
  field.setSelectionRange(at,at+selected.length+2);
}
