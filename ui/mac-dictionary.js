// A single explicit selection is looked up locally. No clipboard reads,
// proactive requests, saved search terms or HTML from dictionary entries.
const macDictionary=(()=>{
  const available=()=>desktop&&/^Mac/.test(navigator.platform);
  const valid=term=>!!term&&term.length<=64&&term.split(' ').length<=8&&
    term.split(' ').every(part=>/^\p{L}[\p{L}\p{M}]*(?:['’-]\p{L}[\p{L}\p{M}]*)*$/u.test(part));
  let serial=0,request;
  function close(restore=true){
    if(!request)return;
    const {dialog,owner,id,field,selection,source,timer}=request;
    request=null;clearTimeout(timer);
    dialog.close();dialog.remove();
    if(!restore||owner!==fileInfo||id!==documentId||source!==state.text||switching||pageBusy||composing)return;
    if(field&&active?.field===field&&field.isConnected){
      field.focus({preventScroll:true});
      field.setSelectionRange(...selection);
    }
  }
  function receive(info){
    if(!request||!request.pending||request.serial!==info.serial||request.id!==info.documentId)return;
    const {owner,id,source,dialog,output}=request;
    if(!dialog.open||fileInfo!==owner||documentId!==id||state.text!==source)return close(false);
    clearTimeout(request.timer);request.pending=false;
    const messages={
      invalid:'请选择一个词或简短词组。',
      missing:'本机词典中没有找到这个词的释义。',
      restricted:'系统无法为本次查词关闭网络，已停止查询。',
      busy:'本机词典正忙，请稍后重试。',
      timeout:'本机词典未及时响应，请重试。'
    };
    const text=info.status==='ok'&&typeof info.text==='string'&&info.text.trim()?info.text.slice(0,4096):'';
    output.textContent=text||(Object.hasOwn(messages,info.status)?messages[info.status]:'本机词典暂时不可用。');
    output.setAttribute('aria-busy','false');
  }
  function open(selected){
    if(!available()||composing||switching||pageBusy||request||document.querySelector('dialog[open]'))return;
    const field=document.activeElement===active?.field?active.field:null;
    const selection=field?[field.selectionStart,field.selectionEnd,field.selectionDirection]:null;
    if(field&&field.selectionEnd-field.selectionStart>96)return notify('请选择一个词或简短词组');
    const text=selected??webSearch.selectedText();
    if(typeof text!=='string'||!text.trim())return notify('请先在文稿中选中要查的词');
    const term=text.trim();
    if(!valid(term))return notify('请选择一个词或简短词组，最多 64 个字符');
    const dialog=document.createElement('dialog');
    dialog.id='mac-dictionary';dialog.setAttribute('aria-labelledby','dictionary-term');
    dialog.innerHTML='<div><small>本机词典</small><button type="button" autofocus>关闭</button></div>'+
      '<strong id="dictionary-term"></strong><output role="status" aria-busy="true">正在查询…</output>';
    dialog.querySelector('strong').textContent=term;
    const output=dialog.querySelector('output');
    const id=documentId;
    const seq=serial=serial===0xffffffff?1:serial+1;
    const failure=status=>receive({documentId:id,serial:seq,status});
    request={dialog,field,selection,source:state.text,owner:fileInfo,id,serial:seq,output,
      pending:true,timer:setTimeout(()=>failure('timeout'),7000)};
    dialog.querySelector('button').onclick=()=>close();
    dialog.oncancel=e=>{e.preventDefault();close()};
    dialog.onkeydown=e=>{e.stopPropagation();if(e.key==='Escape'){e.preventDefault();close()}};
    dialog.onclose=()=>{if(request?.dialog===dialog)close(false)};
    document.body.append(dialog);dialog.showModal();
    try{send('lookupDefinition',{serial:seq,term})}catch{failure('unavailable')}
  }
  hooks.start.push(()=>{
    if(!available())return;
    resetHooks.push(()=>close(false));
    pageChanged.push(()=>close(false));
  });
  return {available,open,receive};
})();
