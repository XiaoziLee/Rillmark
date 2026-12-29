function createTable(){
  const f=active?.field;
  if(!f||state.raw)return false;
  const line=f.value;
  if(!/^\s*\|.*\|\s*$/.test(line)||line.includes('\n'))return false;
  const source=call({op:'grid',action:'create',text:line}).source;
  replaceActive(source);
  draw(active.start);
  return true;
}
hooks.activate.push((node,b,text,opt)=>{
  if(b.kind!=='table'||opt.keepRange)return false;
  try {
    const offset=state.inline&&Number.isInteger(opt.row)&&Number.isInteger(opt.col)?state.caret-b.start:undefined;
    openGrid(node,text,opt.row,opt.col,offset,opt.macCell,opt.macEdge);
    if(opt.historyCell&&opt.selection&&macGridHistory.owns(document.activeElement))
      document.activeElement.setSelectionRange(...opt.selection);
    return true;
  }catch(e){notify(e.message);node.replaceChildren();return false}
});
hooks.key.push((e,key,mod)=>{
  const f=active?.field;
  if(!f||e.target!==f||state.raw||mod||e.shiftKey||key!=='enter'||f.selectionStart!==f.value.length)return false;
  try { if(!createTable())return false }
  catch(err){notify(err.message)}
  e.preventDefault();
  return true;
});
// Build the complete table only on confirmation. The old keyboard
// selection stays addressable while the picker owns the first responder.
function newMacTable(){
  const editor=active,field=editor?.field,source=state.text,owner=fileInfo;
  const target=field??editor?.node;
  const anchor=target?.getBoundingClientRect();
  const y=field?caretY(field):anchor?.bottom??innerHeight*.38;
  const {dialog,form,msg,rows,cols,cancel,ok}=gridSizeForm('插入表格','插入');
  dialog.id='new-table';
  rows.value=cols.value=2;
  const sync=macGridSizePicker(dialog,rows,cols,update,true);
  function update(){
    sync();
    const h=rows.valueAsNumber,w=cols.valueAsNumber;
    ok.disabled=!(Number.isInteger(h)&&Number.isInteger(w)&&h>0&&w>0&&h*w<=5000);
    msg.textContent=ok.disabled?'请输入正整数，最多 5000 格':'';
    msg.hidden=!ok.disabled;
  }
  const dismiss=editorDismissal(dialog,cancel,field);
  dialog.onpointerdown=event=>{
    if(event.target!==dialog)return;
    const box=dialog.getBoundingClientRect();
    if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom){
      event.preventDefault();dismiss();
    }
  };
  form.oninput=update;
  form.onsubmit=event=>{
    event.preventDefault();update();
    if(!dialog.open||ok.disabled||composing)return;
    if(owner!==fileInfo||editor!==active||source!==state.text||switching||pageBusy||state.readOnly||
       field&&!field.isConnected||streamSelection.current){
      dismiss();notify('文稿位置已变，请重新选择插入位置');return;
    }
    let table;
    try{table=call({op:'grid',action:'blank',row:rows.valueAsNumber,col:cols.valueAsNumber}).source}
    catch(err){msg.hidden=false;msg.textContent=err.message;return}
    dismiss();insertBlock(table,0);
  };
  update();document.body.append(dialog);dialog.showModal();
  const x=anchor?.left??(innerWidth-dialog.offsetWidth)/2;
  const top=y+dialog.offsetHeight+25>innerHeight?y-dialog.offsetHeight-18:y+18;
  dialog.style.left=Math.max(6,Math.min(innerWidth-dialog.offsetWidth-6,x))+'px';
  dialog.style.top=Math.max(6,Math.min(innerHeight-dialog.offsetHeight-6,top))+'px';
  rows.select();localInline.schedule();
}
hooks.start.push(()=>{
  resetHooks.push(()=>$('#new-table')?.close());
  button('#tools','表格',desktop&&window.__rillMac===true?'插入表格 (⌘⌥T)':'新建两列表格',()=>{
    if(pageBusy||switching||composing||state.readOnly||streamSelection.rejectCommand())return;
    if(desktop&&window.__rillMac===true&&!state.raw)return newMacTable();
    const table=call({op:'grid',action:'create',text:'| 列一 | 列二 |'}).source;
    insertBlock(table,0);
  },'insert-table');
});
