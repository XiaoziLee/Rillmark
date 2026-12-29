function macLiteralField(){
  return desktop&&window.__rillMac===true&&!state.raw&&(active.block.literal||
    ['metadata','context-pending'].includes(active.block.kind)||active.inlineEquation||
    completeFence(active.field.value)||equationBounds(active.field.value));
}
function applyHeading(level){
  if(pageBusy||state.readOnly||composing)return;
  if(streamSelection.current)return streamHeading(level);
  if(!active)draw(state.caret);
  if(!active?.field||!state.raw&&['math','code'].includes(active.block.kind))return;
  if(macLiteralField())return;
  updateSelection({op:'edit',action:'heading',value:String(level)});
}
hooks.key.push((e,key,mod)=>{
  if(desktop&&window.__rillMac===true&&e.metaKey&&!e.ctrlKey&&!e.altKey&&!e.shiftKey&&
      (key==='='||key==='-')&&(e.target===active?.field||e.target.id==='stream-selection'||e.target===document.body)){
    e.preventDefault();
    if(!e.repeat)executeEditorCommand(key==='='?'promote':'demote');
    return true;
  }
  if(!mod||e.altKey||e.shiftKey||!/^[0-6]$/.test(key)||e.target.closest('dialog,input'))return false;
  e.preventDefault();applyHeading(Number(key));return true;
});
const paragraphKinds={bullets:'无序列表',numbers:'有序列表',tasks:'任务列表',toggleTasks:'切换任务完成状态',quote:'引用'};
function listEditMode(){
  const two=syntaxFeatures.looseLists;
  if(desktop&&window.__rillMac===true&&!state.raw)return two?'mac-two':'mac';
  return two?'two':'';
}
function applyParagraph(action){
  if(!Object.hasOwn(paragraphKinds,action)||pageBusy||state.readOnly||composing||streamSelection.rejectCommand())return;
  if(!active)draw(state.caret);
  if(!active?.field||!state.raw&&['math','code'].includes(active.block.kind))return;
  if(macLiteralField())return;
  if(action==='toggleTasks'&&macBlocks.listCommand(action))return;
  const value=action==='toggleTasks'?listEditMode():'';
  try{updateSelection({op:'edit',action,value})}catch(e){notify(e.message)}
}
hooks.key.push((event,key,mod)=>{
  if(!mod||!event.shiftKey||event.altKey||event.target.closest('dialog,input'))return false;
  const action={Digit7:'numbers',Digit8:'bullets',Digit9:'tasks',Period:'quote'}[event.code];
  if(!action)return false;
  event.preventDefault();applyParagraph(action);return true;
});
hooks.start.push(()=>{
  const list=document.createElement('select');
  list.id='headings';list.setAttribute('aria-label','标题级别');
  list.title='正文及标题 (⌘0–6)';
  list.add(new Option('段落',''));list.options[0].disabled=true;
  for(let i=0;i<=6;i++)list.add(new Option(i?'标题 '+i:'正文',String(i)));
  list.add(new Option('标题提升一级','promote'));
  list.add(new Option('标题降低一级','demote'));
  for(const [action,label] of Object.entries(paragraphKinds))list.add(new Option(label,action));
  list.add(new Option('在前面插入段落','insert-before'));
  list.add(new Option('在后面插入段落','insert-after'));
  list.add(new Option('引用链接与定义…','reference-link'));
  list.add(new Option('插入脚注…','footnote'));
  list.add(new Option('YAML 文首信息','frontmatter'));
  list.onchange=()=>{
    if(!/^[0-6]$/.test(list.value))executeEditorCommand(list.value);
    else applyHeading(list.value);
    list.value='';
  };
  $('#tools').prepend(list);
});

hooks.key.push((e,key,mod)=>{
  const f=active?.field;
  const mac=desktop&&window.__rillMac===true&&!state.raw;
  const adjust=mac&&e.metaKey&&!e.ctrlKey&&!e.shiftKey&&(key==='['||key===']');
  if(!adjust&&(key!=='tab'||mod)||e.altKey||state.readOnly||pageBusy||switching||!f||e.target!==f||
      ['math','code'].includes(active.block.kind)||macLiteralField())return false;
  const action=e.shiftKey||key==='['?'unnest':'nest';
  if(mac&&macBlocks.listCommand(action,e.repeat&&adjust)){
    e.preventDefault();return true;
  }
  const start=f.value.slice(0,f.selectionStart).lastIndexOf('\n')+1;
  const marker=/^[ \t]*(?:[-+*]|\d{1,9}[.)])[ \t]/.test(f.value.slice(start));
  if(!marker&&!(mac&&macBlocks.describe(f.value,active.block)?.rows.some(r=>r.start===start&&r.continuation)))return false;
  e.preventDefault();
  if(!e.repeat||!adjust)try{
    updateSelection({op:'edit',action,value:listEditMode()});
  }catch(error){notify(error.message)}
  return true;
});

hooks.key.push((e,key,mod)=>{
  if(!mod||e.altKey||state.readOnly||pageBusy||!active?.field||active.field!==e.target)return false;
  const action=!e.shiftKey&&key==='u'?'underline':e.shiftKey&&key==='x'?'strike':e.shiftKey&&key==='h'?'mark':null;
  if(!action)return false;
  e.preventDefault();format(action);return true;
});
