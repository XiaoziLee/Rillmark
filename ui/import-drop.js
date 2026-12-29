// A dropped File is a capability to read exactly one item. Do not forward
// its filesystem path, resolve sibling resources or read before confirmation.
hooks.start.push(()=>{
  if (!desktop) return;
  const allowed=/\.(docx|odt|epub|rtf|tex|ltx|latex|rst|rest|org|wiki|mediawiki|dokuwiki|textile|opml)$/i;
  document.addEventListener('drop',event=>{
    if(event.target.closest?.('#workspace-panel'))return;
    const files=Array.from(event.dataTransfer?.files||[]);
    if (!files.some(file=>allowed.test(file.name))) return;
    // Prevent the image insertion handler from consuming the same gesture.
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!scrollPane.contains(event.target)||state.readOnly||pageBusy||switching||composing) return;
    if (files.length!==1) return notify('请一次只拖入一份要导入的文稿');
    const [file]=files;
    if (!file.size||file.size>16*1024*1024) return notify('请拖入非空文稿，最大 16 MiB');
    if (file.name.length>255||/[\\/\x00-\x1f\x7f:]/.test(file.name)) return notify('文稿名称无效');
    pandocDialog.read(file);
  },true);
});

function prepareDocumentDrop(box,file) {
  const title=document.createElement('strong');
  title.className='dropped-document';
  title.textContent=file.name;
  box.querySelector('form p').replaceWith(title);
  const message=document.createElement('p');
  message.setAttribute('role','status');
  message.textContent='确认后读取文件。转换完成后，若当前文稿有未保存的更改，将先询问是否切换。';
  box.querySelector('.export-actions').before(message);
  const submit=box.querySelector('button[type=submit]');
  submit.textContent='导入副本';
  const original=fileInfo;
  const reader=new FileReader();
  box.addEventListener('close',()=>{if(reader.readyState===FileReader.LOADING)reader.abort();});
  const valid=()=>box.open&&fileInfo===original&&!pageBusy&&!switching&&pendingSave===null&&!state.readOnly;
  function failed() {
    if (!box.open) return;
    message.textContent='无法完整读取拖入的文件，请重新选择文稿。';
    submit.disabled=false;
  }
  reader.onerror=failed;
  reader.onload=()=>{
    if (!valid()) {box.close();return;}
    const raw=reader.result,comma=raw.indexOf(',');
    if (comma<0||raw.length-comma-1!==4*Math.ceil(file.size/3)) return failed();
    box.close();
    switchDocument('importDropped',{name:file.name,data:raw.slice(comma+1)});
  };
  return ()=>{
    if (submit.disabled||!valid()) return;
    submit.disabled=true;
    message.textContent='正在读取文稿…';
    try {reader.readAsDataURL(file);}
    catch {failed();}
  };
}
