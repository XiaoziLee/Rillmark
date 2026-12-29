// Opening a damaged recovery copy or removing a retired one is independent
// of the current checkpoint. Keep both problems visible until dismissed.
function draftNotice(info){
  if(!desktop||!['recovery','cleanup','directory','versions'].includes(info.reason))return;
  let panel=$('#draft-notice');
  if(!panel){
    panel=document.createElement('aside');
    panel.id='draft-notice';
    panel.setAttribute('aria-label','保存与恢复');
    const messages=document.createElement('div');
    messages.setAttribute('role','alert');
    const close=document.createElement('button');
    close.type='button';close.textContent='知道了';
    close.onmousedown=e=>e.preventDefault();
    close.onclick=()=>panel.remove();
    panel.append(messages,close);
    document.body.append(panel);
  }
  const lines=panel.firstElementChild;
  const id='draft-notice-'+info.reason;
  const message=$('#'+id)||document.createElement('p');
  message.id=id;
  message.textContent=info.message;
  if(!message.isConnected)lines.append(message);
}

function directoryNotice(info){
  if(!info.directoryWarning)return;
  draftNotice({reason:'directory',message:'已写入「'+info.name+'」，但未能确认目录同步。请核对文件并在其他位置保留副本。'});
}

function versionNotice(info){
  if(info.versionWarning)draftNotice({reason:'versions',
    message:'「'+info.name+'」已写入磁盘，但未能确认历史版本。请检查磁盘空间，在本机历史版本中重新保留。'});
}
