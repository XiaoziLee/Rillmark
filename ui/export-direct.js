// Retain a single submission path for validation, persistence, and
// document-local settings. The ordinary Apply button never starts an export.
function directExport(form,kind,run){
  const box=form.closest('dialog'),actions=form.querySelector('.export-actions');
  const submit=actions.querySelector('button[type=submit]');
  const row=document.createElement('div');
  row.className='export-direct';
  const html=kind==='html';
  const large=state.large,owner=fileInfo;
  const button=document.createElement('button');
  button.type='button';
  button.name='applyAndExport';
  let format;
  if(html){
    const label=document.createElement('label');
    label.textContent='导出格式';
    format=document.createElement('select');
    format.name='directFormat';
    format.append(large?new Option('分块 HTML','export-stream-html'):
      new Option('带样式 HTML','export-html'),new Option('无样式 HTML','export-plain'));
    if(large)format.append(new Option('内嵌图片 HTML','export-stream-images'));
    label.append(format);
    row.append(label);
  }
  button.textContent=html?'应用并导出':'应用并打印或另存 PDF…';
  row.append(button);actions.before(row);
  button.onclick=()=>{
    if(!box.open||pageBusy||switching||composing||submit.disabled)return;
    if(owner!==fileInfo||state.large!==large)return notify('文稿已变化，请重新打开导出设置');
    const action=format?.value??'print';
    if(html&&!(large?['export-stream-html','export-plain','export-stream-images']:
      ['export-html','export-plain']).includes(action))return;
    // Use the real apply control so browser form validation and the form's
    // own source/margin checks both run before creating a file or print job.
    submit.click();
    if(!box.open&&owner===fileInfo)run(action);
  };
  return button;
}
