// This function body runs in a fresh WebKitGTK view inside the guest.
// A real XTest keyboard supplies every input, save, source and history key.
// Only the read latency and browser download destination are controlled.
const assert=(ok,message)=>{if(!ok)throw Error(message)};
const delay=()=>new Promise(resolve=>setTimeout(resolve,25));
async function wait(label,test,command){
  for(let n=0;n<400;n++){
    if(test())return;
    if(command)document.title='selection-'+command;
    await delay();
  }
  throw Error(label+' timeout '+keys.map(k=>k.code).join(','));
}
const keys=[];
await wait('ready',()=>document.body.dataset.ready==='true');
assert(!desktop,'unexpected IPC');
const utf8=text=>new TextEncoder().encode(text);
const prefix='\ufeff首🌿',start=prefix+'始\r\n',tail='\r\n\r后文\n\n'+'尾'.repeat(720000);
const fill='x'.repeat(6*65536-utf8(start).length),source=start+fill+'终点'+tail;
const edited=prefix+'abc'+tail;
const file=new File([source],'跨页.md');
await webOpen(file);
await flow.jump({page:0,offset:1});
assert(state.large&&!state.raw&&!state.readOnly,'editable preview required');

let release,blocked=false;
const gate=new Promise(resolve=>release=resolve);
const store=flow.store,fetch=store.fetch;
store.fetch=async(...args)=>{
  if(args[0]===0&&args[1]===4){blocked=true;await gate}
  return fetch(...args);
};
const saves=[];
downloadMarkdown=blob=>saves.push(blob);
const current=()=>patchedWebDocument(browserFile,sortedPatches());
async function exact(blob,text){
  const actual=new Uint8Array(await blob.arrayBuffer()),expected=utf8(text);
  assert(actual.length===expected.length,'size '+actual.length+' expected '+expected.length);
  const mismatch=expected.findIndex((value,index)=>value!==actual[index]);
  assert(mismatch===-1,'wrong byte at '+mismatch);
}
function lock(){
  document.getElementById('view').click();
  document.getElementById('readonly-mode').click();
}
const inputs=[];
document.addEventListener('beforeinput',e=>{
  if(e.isTrusted&&e.inputType==='insertText')inputs.push(e.data);
},true);
document.addEventListener('keydown',e=>{
  if(e.isTrusted&&e.key!=='Control')keys.push(e);
},true);
streamSelection.select({page:6,offset:2},{page:0,offset:3});
await wait('held read',()=>blocked);
const item=streamSelection.current;
assert(item&&!item.data&&document.activeElement.id==='stream-selection','wrong selection');
await wait('text and commands',()=>keys.length>=5,'type');
assert(keys.slice(0,5).map(k=>k.code).join(',')==='KeyA,KeyB,KeyC,KeyS,Slash','unexpected keyboard sequence');
assert(inputs.join('')==='abc','missing committed text');
assert(keys.slice(3,5).every(e=>e.ctrlKey&&e.defaultPrevented),'save or source command not handled');
function held(){
  assert(!saves.length&&!dirty&&streamInput.pending&&!state.raw&&!state.readOnly,'early save or view change');
  assert(streamSelection.current===item&&document.activeElement.id==='stream-selection','lost focus');
}
held();
assert(document.getElementById('toast').textContent.includes('请等待读取'),'source guard');
lock();
held();
assert(document.getElementById('toast').textContent.includes('等待选区输入'),'read-only guard');
await exact(current(),source);
release();
await wait('save',()=>saves.length&&dirty&&!streamInput.pending);
await exact(saves[0],edited);
await exact(current(),edited);
document.getElementById('source').click();
assert(state.raw,'source remained locked');
document.getElementById('source').click();
assert(!state.raw,'cannot leave source');
lock();
assert(state.readOnly&&!active,'read-only remained locked');
lock();
assert(!state.readOnly,'cannot resume');
await wait('undo',()=>!dirty&&!!streamSelection.current?.data,'undo');
assert(streamSelection.current.span.direction==='backward','selection direction lost');
await exact(current(),source);
await wait('redo',()=>dirty&&!streamSelection.current,'redo');
await exact(current(),edited);
await exact(file,source);
assert(saves.length===1&&keys.length===7&&keys[5].code==='KeyZ'&&keys[6].code==='KeyY','duplicate save or history');
return 'original='+file.size+' saved='+saves[0].size+' saves='+saves.length+' mode_guards=2 backward=1 redo=1';
