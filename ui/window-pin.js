// Always-on-top applies to the host, never a file or an editor preference.
const windowPin=(()=>{
  let button,active=false,pending;
  function toggle(){
    if(!button||pending||composing||pageBusy||switching)return;
    if(document.body.classList.contains('fullscreen'))return notify('退出全屏后可调整窗口置顶');
    button.disabled=true;
    const release=()=>{pending=null;button.disabled=false};
    pending=setTimeout(()=>{release();notify('未收到置顶状态，请重试')},3000);
    try{send('windowPin',{active:!active})}
    catch{clearTimeout(pending);release();notify('无法设置窗口置顶')}
  }
  function receive(reply){
    if(!button||typeof reply.active!=='boolean')return;
    clearTimeout(pending);pending=null;
    button.disabled=false;
    const changed=active!==reply.active;
    active=reply.active;
    button.setAttribute('aria-pressed',String(active));
    if(reply.fullscreen)return notify('退出全屏后可调整窗口置顶');
    if(!changed)notify('置顶状态未改变');
  }
  function attach(panel,close){
    if(!desktop)return;
    button=document.createElement('button');button.type='button';button.id='window-pin';
    button.textContent='窗口置顶';
    button.title='仅当前窗口。显示顺序由系统窗口管理器决定';
    button.setAttribute('aria-pressed','false');
    button.onclick=()=>{close();toggle()};
    panel.append(button);
  }
  return {attach,toggle,receive};
})();
