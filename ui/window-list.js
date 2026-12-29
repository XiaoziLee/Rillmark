// A live window switch never goes through loadFile or a file picker.
const editorWindows=(()=>{
  const dialog=document.createElement('dialog');
  dialog.id='window-list';
  dialog.setAttribute('aria-label','切换窗口');
  dialog.innerHTML='<div><strong>切换窗口</strong><button type="button" aria-label="关闭窗口列表">×</button></div>'+
    '<section></section><output></output><button type="button">新建窗口</button>';
  const list=dialog.querySelector('section'),note=dialog.querySelector('output');
  let serial=0;
  function close(){
    serial++;
    const field=dialog.open&&active?.field;
    const span=field&&[field.selectionStart,field.selectionEnd,field.selectionDirection];
    if(dialog.open)dialog.close();
    list.replaceChildren();
    dialog.remove();
    // GTK/WebKit and Chromium may reset the caret when restoring focus to
    // the editor after a modal dialog. Never target a replacement document.
    if(field&&field===active?.field&&field.isConnected)field.setSelectionRange(...span);
  }
  function available(){
    return desktop&&!switching&&!composing&&!document.querySelector('dialog[open]');
  }
  function cycle(backward){
    if(available())send('switchWindow',{action:'cycle',backward});
  }
  function open(){
    if(!available())return;
    document.body.append(dialog);
    dialog.showModal();
    note.textContent='正在读取已打开的窗口…';
    send('switchWindow',{action:'list',serial:++serial});
  }
  function receive(info){
    if(info.message)return notify(info.message);
    if(!dialog.open||info.serial!==serial)return;
    list.replaceChildren();
    for(const row of info.rows){
      const item=document.createElement('button'),name=document.createElement('bdi'),details=document.createElement('small');
      item.type='button';name.textContent=row.name;
      const label=[row.active?'当前':'窗口 '+row.key.slice(1),row.saving?'保存中':row.dirty?'未保存':''];
      details.textContent=label.filter(Boolean).join(' · ');
      if(row.active)item.setAttribute('aria-current','true');
      item.append(name,details);
      item.onclick=()=>{
        close();
        if(!row.active&&available())send('switchWindow',{action:'focus',key:row.key});
      };
      list.append(item);
    }
    note.textContent=info.rows.length>1?'Ctrl + Tab 切换，按住 Shift 反向切换':'此进程只打开了当前窗口';
    list.querySelector('button:not([aria-current])')?.focus({preventScroll:true});
  }
  dialog.querySelector('button').onclick=close;
  dialog.lastElementChild.onclick=()=>{close();independentWindow()};
  dialog.oncancel=e=>{e.preventDefault();close()};
  dialog.onkeydown=e=>{
    if(!['ArrowDown','ArrowUp'].includes(e.key)||e.isComposing)return;
    e.preventDefault();
    const rows=[...list.children],at=rows.indexOf(document.activeElement);
    const dir=e.key==='ArrowDown'?1:-1;
    rows[(Math.max(0,at)+dir+rows.length)%rows.length]?.focus();
  };
  hooks.start.push(()=>{
    if(!desktop)return;
    window.rillWindows=receive;
    resetHooks.push(close);
    document.addEventListener('keydown',e=>{
      if(e.key!=='Tab'||!e.ctrlKey||e.metaKey||e.altKey||e.isComposing||e.keyCode===229||!available())return;
      e.stopImmediatePropagation();e.preventDefault();
      if(!e.repeat)cycle(e.shiftKey);
    },true);
  });
  return {open,cycle};
})();
