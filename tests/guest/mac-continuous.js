// Injected only into the disposable native-windows.py host.
const continuousReceive=window.rillNative;
let startedFlow=false,lateInput=false;
const reportFlow=name=>send('painted',{name:'continuous-'+name,loaded:true,large:true});
const untilFlow=async(description,ready)=>{
  const start=performance.now();
  while(!ready()){
    if(performance.now()-start>18000)throw Error('timeout '+description+' '+JSON.stringify({
      hidden:document.hidden,raw:state.raw,scroll:scrollPane.scrollTop,frame:window.flowFrames,
      active:active?.start,end:active?.end,next:blocks[blocks.indexOf(active?.block)+1]?.start,
      bottom:active?.field?.getBoundingClientRect().bottom,dirty,id:documentId}));
    await new Promise(ok=>{window.flowAck=ok;reportFlow('wait')});
  }
};
function pressFlow(key,ctrlKey=true){
  const event=new KeyboardEvent('keydown',{key,ctrlKey,bubbles:true,cancelable:true});
  (active?.field??document.body).dispatchEvent(event);
  if(!event.defaultPrevented)throw Error('not handled: '+key);
}
async function inspectFlow(stage){
  await new Promise(ok=>{window.flowAck=ok;reportFlow(stage)});
}
async function checkContinuous(){
  await untilFlow('initial window',()=>flow.store&&!pageBusy&&!flow.reading&&paper.querySelector('p'));
  pressFlow('Home');
  await untilFlow('editor',()=>active?.field);
  pressFlow('/');
  await untilFlow('source',()=>state.raw&&active?.field?.value.length===4096);
  const field=active.field;
  field.setSelectionRange(4096,4096);
  const advance=window.advanceFlowProbe;
  let steps=0;
  window.flowFrames=0;
  for(let i=0;i<15;i++){
    if(!advance)requestAnimationFrame(()=>window.flowFrames++);
    const top=scrollPane.scrollTop;
    scrollPane.scrollBy(0,830);
    scrollPane.dispatchEvent(new Event('scroll'));
    if(advance){advance();steps++}
    await untilFlow('scroll step '+i,()=>scrollPane.scrollTop>top);
    await inspectFlow('wait');
  }
  await untilFlow('detached neighbour',()=>active?.field===field&&
    field.getBoundingClientRect().bottom<scrollPane.getBoundingClientRect().top&&
    blocks[blocks.indexOf(active.block)+1]?.start>active.end);
  await inspectFlow('scroll:'+scrollPane.scrollTop);
  await inspectFlow(advance?'steps:'+steps:'frames:'+window.flowFrames);
  const diag=stage=>inspectFlow('diag:'+JSON.stringify({
    stage,top:scrollPane.scrollTop,same:field===active?.field,
    start:active?.start,selection:active?.field?.selectionStart,end:active?.field?.selectionEnd,
    window:flow.store.pieces[0].page,token:state.text.indexOf('👩🏽‍💻'),
    firstNonX:state.text.search(/[^x]/),focus:active?.field===document.activeElement,
    caret:state.caret,patch:pageEdits.get(0)?.text?.slice(4089,4112)}));
  await diag('before');
  pressFlow('Delete',false);
  await untilFlow('delete',()=>dirty&&pageEdits.size===1);
  await diag('delete');
  pressFlow('z');
  await untilFlow('undo',()=>!dirty&&!pageEdits.size&&active?.field);
  await inspectFlow('original');
  pressFlow('y');
  await untilFlow('redo',()=>dirty&&pageEdits.size===1&&active?.field);
  await diag('redo');
  const save=async(version,expected,remains)=>{
    pressFlow('s');
    await untilFlow('save '+version,()=>documentId===version&&!pendingSave&&!pageBusy);
    if(dirty!==remains)throw Error('dirty flag after '+version);
    await inspectFlow(expected);
  };
  await save(2,'removed',true);
  if(!lateInput)throw Error('missing late edit');
  await save(3,'edited',false);
  for(const [key,version,expected] of [['z',4,'original'],['y',5,'edited']]){
    for(let i=0;i<2;i++){
      await untilFlow('active before '+key,()=>!flow.reading&&active?.field);
      pressFlow(key);
      await untilFlow('history '+key,()=>!pageBusy&&!flow.reading&&active?.field&&dirty);
      const before='x'.repeat(4096);
      const token=i===0?'y':key==='z'?'👩🏽‍💻':'紧接着输入🌿';
      if(!state.text.startsWith(before+token))throw Error('incorrect '+key+' step '+i);
    }
    await save(version,expected,false);
  }
  reportFlow('done');
}
window.rillNative=m=>{
  try{
    if(m.type==='liveSave'&&m.status==='prepared'&&!lateInput){
      const field=active?.field;
      if(!field||!pendingSave||field.disabled)throw Error('cannot edit during staged save');
      const text='紧接着输入🌿';
      field.setRangeText(text,field.selectionStart,field.selectionEnd,'end');
      field.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:text}));
      lateInput=true;
    }
    continuousReceive(m);
    if(m.type==='error'||m.type==='draftError'||m.directoryWarning||m.status==='failed')
      throw Error(m.message||'save or draft warning');
    if(m.type==='opened'&&!startedFlow){
      if(!state.large||!m.liveSave||!m.draftTickets)throw Error('missing long-file support');
      startedFlow=true;
      checkContinuous().catch(error=>reportFlow('error:'+error.message));
    }
  }catch(error){reportFlow('error:'+error.message)}
};
