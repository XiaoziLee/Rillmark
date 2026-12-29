// Snapshot the choice when a document is created. Changing it later must not
// re-encode an open document, including an empty existing file or a draft.
const newDocumentEnding=(()=>{
  const key='rillmark.newline',choices=['auto','lf','crlf'];
  const platform=/^Win/i.test(navigator.userAgentData?.platform||navigator.platform)?'crlf':'lf';
  const choice=value=>choices.includes(value)?value:'auto';
  let mode='auto';
  try {mode=choice(localStorage.getItem(key));} catch {}
  const value=()=>(mode==='auto'?platform:mode)==='crlf'?'\r\n':'\n';
  function mount(panel){
    const row=document.createElement('section');
    row.id='new-line-ending';row.className='theme-options';
    row.setAttribute('role','group');row.setAttribute('aria-label','新文稿的换行符');
    const title=document.createElement('span');
    title.textContent='新文稿的换行符';
    const hint=document.createElement('span');
    hint.setAttribute('role','status');
    const controls=choices.map(id=>{
      const button=document.createElement('button');
      button.id='new-line-'+id;button.type='button';button.value=id;
      button.textContent=id==='auto'?'平台默认':id.toUpperCase();
      button.onclick=()=>{
        mode=id;refresh();
        try {localStorage.setItem(key,mode);}
        catch {notify('换行设置仅在此窗口有效');}
      };
      return button;
    });
    function refresh(){
      for(const button of controls)button.setAttribute('aria-pressed',String(button.value===mode));
      hint.textContent='下次新建使用 '+(value()==='\n'?'LF':'CRLF')+'，当前文稿不变。';
    }
    window.addEventListener('storage',event=>{
      if(event.key===key||event.key===null){mode=choice(event.newValue);refresh();}
    });
    row.append(title,...controls,hint);panel.append(row);
    refresh();
  }
  return {value,mount};
})();
