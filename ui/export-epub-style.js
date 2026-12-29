// Never insert the source into a <style> element. Only send the explicit
// file selection as canonical selectors and declarations for this export.
function epubStyle(form,block){
  const row=document.createElement('div');
  row.className='epub-style';
  row.innerHTML='<input type="file" accept=".css,text/css" hidden aria-label="选择电子书 CSS 文件">'+
    '<button type="button">选择排版样式…</button><button type="button" hidden>移除样式</button>'+
    '<p role="status"></p>';
  form.querySelector('.convert-cover').after(row);
  const [choose,remove]=row.querySelectorAll('button');
  const note=row.querySelector('p'),input=row.querySelector('input');
  const dialog=form.closest('dialog'),format=form.elements.format;
  let serial=0,rules;
  function clear(){
    serial++;input.value='';rules=undefined;
    remove.hidden=true;choose.textContent='选择排版样式…';
    note.textContent='可选 UTF-8 CSS，最大 64 KiB。支持标题、段落等静态样式，例如 p { text-indent: 2em; }。';
    block(false);
  }
  function update(){
    row.hidden=input.disabled=format.value!=='epub';
    if(row.hidden)clear();
  }
  choose.onclick=()=>input.click();
  remove.onclick=()=>{clear();choose.focus()};
  dialog.addEventListener('close',clear);
  input.onchange=async()=>{
    const file=input.files?.[0];
    if(!file||row.hidden||!dialog.open)return;
    clear();
    const id=serial;
    const current=()=>id===serial&&dialog.open&&!row.hidden&&format.value==='epub';
    remove.hidden=false;choose.textContent='更换样式…';
    block(true);note.textContent='正在核对样式…';
    try{
      if(!/\.css$/i.test(file.name)||!file.size||file.size>65536)
        throw Error('请选择非空的 CSS 文件，最大 64 KiB');
      const bytes=await file.arrayBuffer();
      if(!current())return;
      if(bytes.byteLength!==file.size)throw Error('未能完整读取样式文件');
      let text;
      try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
      catch{throw Error('请使用 UTF-8 编码的样式文件')}
      const parsed=localThemeRules.parseBook(text);
      note.textContent=file.name+' · '+parsed.length+' 条规则，仅本次导出。实际排版由阅读器决定。';
      rules=parsed;block(false);
    }catch(err){
      if(current())note.textContent=err.message+'。请更换或移除样式后继续。';
    }
  };
  function include(settings){
    if(format.value==='epub'&&rules)settings.epubStyle=rules;
    return settings;
  }
  clear();
  return {update,clear,include};
}
