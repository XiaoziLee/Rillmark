function clearFormatOptions(){
  return (syntaxFeatures.superscript?'^':'')+(syntaxFeatures.subscript?'~':'')+(syntaxFeatures.highlight?'=':'');
}
function clearInlineFormat(){
  if(pageBusy||state.readOnly||composing||switching||document.querySelector('dialog[open],#find-panel,#page-search'))return;
  if(streamSelection.current)return notify('请在一段文字中清除格式');
  if(!active)draw(state.caret);
  if(!active?.field||active.inlineEquation||!state.raw&&['math','code','metadata','html','table'].includes(active.block.kind))return;
  const field=active.field,base=active.start,[start,end]=selection(),direction=field.selectionDirection;
  const value=clearFormatOptions();
  try{
    const plan=call({op:'edit',action:'clear-format',value,text:field.value,start,end});
    if(plan.text===field.value)return notify('请选中完整的样式文字，或将光标放进样式中');
    editCommands.record([base+start,base+end,direction],[base+plan.start,base+plan.end,direction],()=>{
      replaceActive(plan.text);
      field.value=plan.text;
      field.focus({preventScroll:true});
      field.setSelectionRange(plan.start,plan.end,direction);
      styleField();markCaret();showCaret();
    });
  }catch(e){notify(e.message)}
}
hooks.key.push((e,key,mod)=>{
  if(!mod||e.altKey||e.shiftKey||e.code!=='Backslash'||e.target.closest('input,select,button,[contenteditable=true]'))return false;
  e.preventDefault();
  if(!e.repeat)executeEditorCommand('clear-format');
  return true;
});
