// A genuine GTK Unicode input context must own the first unconfirmed
// character when the off-window selection read succeeds or is rejected.
const assert=(ok,why)=>{if(!ok)throw Error(why)};
const marks=[];
// Only events on the synthetic input field are tracked. Never include text
// from a real document. Log the GTK event sequence if a check times out.
const trace=[];
const seen=[];
new MutationObserver(changes=>{
  for(const record of changes)for(const node of record.addedNodes){
    if(node.id==='stream-input-recovery')seen.push(node.querySelector('textarea')?.value==='首');
  }
}).observe(document.body,{childList:true});
const wait=async(label,when,action)=>{
  for(let step=0;step<250;step++){
    if(when())return;
    if(action)document.title='selection-'+action;
    await new Promise(resolve=>setTimeout(resolve,25));
  }
  throw Error(label+' timeout dialogs='+seen.join('/')+' pending='+streamInput.pending+' focus='+document.activeElement.id+
    ' error='+!!streamSelection.current?.reason+' '+trace.join(','));
};
await wait('ready',()=>document.body.dataset.ready==='true');
const prefix='\ufeff前😀',head=prefix+'甲\r\n',encode=text=>new TextEncoder().encode(text);
const filler='a'.repeat(6*65536-encode(head).length),tail='\r\n\r结尾\n\n'+'t'.repeat(2200000);
const original=head+filler+'末尾'+tail;
const file=new File([original],'等待选区.md');
await webOpen(file);
await flow.jump({page:0,offset:1});
assert(!desktop&&state.large&&!state.raw&&!state.readOnly,'editable preview required');
let release,reject,blocked=false;
const downloads=[];
const gate=new Promise((ok,fail)=>{release=ok;reject=fail});
const store=flow.store,fetch=store.fetch;
store.fetch=async(...args)=>{
  if(args[0]===0&&args[1]===4){blocked=true;await gate}
  return fetch(...args);
};
downloadMarkdown=blob=>downloads.push(blob);
const commits=[];
for(const name of ['compositionstart','compositionend','beforeinput','input']){
  document.addEventListener(name,e=>{
    if(!e.isTrusted||e.target.id!=='stream-selection')return;
    marks.push(e.type);
    trace.push([e.type,e.inputType||'',e.data==='首'?'target':e.data?.length||0,+composing,+streamInput.pending,+!!e.isComposing,+e.cancelable].join('/'));
    if(e.data==='首'||e.type==='compositionend')console.log('GTK EVENT',trace.at(-1));
    if(e.data==='首')commits.push(e.type);
  },true);
}
streamSelection.select({page:6,offset:2},{page:0,offset:3});
await wait('held read',()=>blocked);
const recovery=()=>document.querySelector('#stream-input-recovery[open] textarea');
await wait('trusted preedit',()=>marks.includes('compositionstart')&&composing,'preedit');
assert(!dirty&&!streamInput.pending&&!recovery()&&!commits.length,'early commit');
// A physical Ctrl+S can terminate GTK's hexadecimal input method. Use
// the editor command itself, keeping all composition events genuine.
if(saveDuringPreedit){
  assert(!streamSelection.current?.data&&document.activeElement.id==='stream-selection','lost held selection');
  saveFile();
  assert(composing&&streamSelection.current?.imeSave===false&&!downloads.length,'save did not wait for composition');
}
const request=saveDuringPreedit?' preedit_save=1':'';
if(scenario==='success'||scenario==='cancel'){
  release();
  await wait('selection data',()=>!!streamSelection.current?.data);
  assert(composing&&!dirty&&!downloads.length&&!recovery()&&!commits.length,'committed or saved before enter');
  const cancel=scenario==='cancel';
  await wait(scenario,()=>!composing&&marks.includes('compositionend')&&(cancel||commits.length),
    cancel?'cancel':'commit');
  if(saveDuringPreedit)await wait('deferred save',()=>downloads.length);
  await new Promise(resolve=>setTimeout(resolve,200));
  assert(downloads.length===Number(saveDuringPreedit)&&!recovery()&&!seen.length&&!streamInput.pending,'unexpected recovery or save');
  assert(cancel?!dirty&&!commits.length:dirty&&commits.length,'wrong dirty state or unrequested commit');
  const actual=new Uint8Array(await patchedWebDocument(browserFile,sortedPatches()).arrayBuffer());
  const bytes=encode(cancel?original:prefix+'首'+tail);
  assert(bytes.length===actual.length&&actual.every((b,i)=>b===bytes[i]),'wrong final text');
  if(saveDuringPreedit){
    const saved=new Uint8Array(await downloads[0].arrayBuffer());
    assert(saved.length===bytes.length&&saved.every((b,i)=>b===bytes[i]),'wrong saved text');
  }
  return 'trusted=1 composition=1 rejected=0 candidate='+(cancel?'none':'U+9996')+
    ' dialogs=0 saves='+downloads.length+' original='+file.size+' final='+actual.length+
    request+(saveDuringPreedit?' saved='+downloads[0].size:'');
}
reject(Error('受控选区读取失败'));
await wait('read refusal',()=>!!streamSelection.current?.reason);
assert(composing&&!streamInput.pending&&!dirty&&!recovery()&&!commits.length,'input not held through refusal');
await wait('trusted commit',()=>!composing&&marks.includes('compositionend')&&commits.length,'commit');
await wait('recovery',()=>!!recovery());
if(saveDuringPreedit)saveFile();
await new Promise(resolve=>setTimeout(resolve,200));
assert(document.querySelectorAll('#stream-input-recovery').length===1&&seen.length===1&&seen[0],'duplicate recovery');
assert(recovery().value==='首'&&recovery().readOnly,'missing or changed candidate');
assert(!downloads.length&&!dirty&&!streamInput.pending&&!pageEdits.size,'changed original or requested download');
const actual=new Uint8Array(await patchedWebDocument(browserFile,sortedPatches()).arrayBuffer());
const bytes=encode(original);
assert(bytes.length===actual.length&&actual.every((b,i)=>b===bytes[i]),'source changed');
return 'trusted=1 composition=1 rejected=1 candidate=U+9996 dialogs=1 saves=0 original='+actual.length+request;
