// Injected only into a disposable Mac host. The scroll position and visible
// row under test come from the document UI, never from flow.jump or draw.
{
  const receive=window.rillNative,advance=window.advanceFlowProbe;
  const signal=stage=>send('painted',{name:'rendered-'+stage,loaded:true,large:true});
  const ack=stage=>new Promise(resolve=>{window.renderedAck=resolve;signal(stage)});
  const token='👩🏽‍💻',windows=new Set(),rows=[];
  let started=false,steps=0,manual=0,frames=0;
  const receipts=[],frameDelays=[];
  function requireState(ok,label){
    if(!ok)throw Error(label+' '+JSON.stringify({steps,manual,frames,rows,windows:[...windows],
      hidden:document.hidden,raw:state.raw,top:scrollPane.scrollTop,dirty,documentId,
      reading:flow.reading,source:active?.field?.value.slice(0,60),toast:$('#toast').textContent,receipts}));
  }
  async function until(label,ready){
    const start=performance.now();
    while(!ready()){
      requireState(performance.now()-start<12000,'timeout '+label);
      await ack('wait');
      if(advance&&flow.store){
        scrollPane.dispatchEvent(new Event('scroll'));
        advance();
      }
    }
  }
  function key(name,shiftKey=false){
    const event=new KeyboardEvent('keydown',{key:name,metaKey:name!=='Escape',shiftKey,bubbles:true,cancelable:true});
    (active?.field??document.body).dispatchEvent(event);
    requireState(event.defaultPrevented,'unhandled '+name);
  }
  function visible(){
    const pane=scrollPane.getBoundingClientRect(),found=[];
    for(const p of paper.querySelectorAll('.flow-run p')){
      const rect=p.getBoundingClientRect();
      if(rect.bottom<=pane.top||rect.top>=pane.bottom)continue;
      const id=/^R(\d{4}) x/.exec(p.textContent);
      if(id)found.push({p,rect,n:Number(id[1]),whole:rect.top>=pane.top+4&&rect.bottom<=pane.bottom-4});
    }
    return found;
  }
  async function scroll(direction,limit){
    let prior=visible();
    for(let i=0;i<330;i++){
      const step=++steps,start=performance.now();
      scrollPane.scrollBy(0,direction*600);
      scrollPane.dispatchEvent(new Event('scroll'));
      if(advance){advance();manual++}
      else{
        // Sample inside WebKit. The host polls every 20 ms, so measuring
        // after the acknowledgement would also count the polling delay.
        requestAnimationFrame(()=>{
          if(document.hidden)return;
          frameDelays.push(Math.round((performance.now()-start)*10)/10);
          frames++;
        });
        await until('visible frame',()=>frames===step);
      }
      await until('rendered paragraph',()=>!pageBusy&&!flow.reading&&visible().length);
      requireState(!state.raw,'switched to source');
      windows.add(flow.store.pieces[0].page);
      const lines=visible();
      for(let j=1;j<lines.length;j++)requireState(lines[j].n===lines[j-1].n+1,'nonconsecutive row');
      if(prior.length)requireState(lines[0].n<=prior.at(-1).n+1&&prior[0].n<=lines.at(-1).n+1,
        'skipped paragraph '+prior.map(p=>p.n)+' to '+lines.map(p=>p.n));
      prior=lines;
      const hit=lines.find(row=>row.whole&&(row.n-limit)*direction>=0);
      if(!hit)continue;
      const {n,p,rect}=hit;
      const x=rect.left+8,y=rect.top+12;
      requireState(p.contains(document.elementFromPoint(x,y)),'paragraph obscured');
      requireState(p.querySelector('strong')?.textContent==='曝光'&&p.querySelector('math msup'),'missing inline markup');
      p.dispatchEvent(new MouseEvent('click',{clientX:x,clientY:y,bubbles:true,cancelable:true}));
      const prefix='R'+String(n).padStart(4,'0')+' x';
      requireState(active?.field===document.activeElement&&active.field.value.startsWith(prefix+token),'click target');
      rows.push(n);
      return prefix;
    }
    throw Error('scroll did not reach '+limit);
  }
  async function history(prefix,redo,expected){
    key('z',redo);
    await until((redo?'redo ':'undo ')+expected,()=>!flow.reading&&!pageBusy&&
      active?.field?.value.startsWith(prefix+expected+' **曝光**'));
  }
  async function change(direction,limit,word){
    const prefix=await scroll(direction,limit);
    const f=active.field;
    f.setSelectionRange(prefix.length,prefix.length);
    const del=new InputEvent('beforeinput',{inputType:'deleteContentForward',bubbles:true,cancelable:true});
    f.dispatchEvent(del);
    requireState(del.defaultPrevented&&dirty&&active.field.value.startsWith(prefix+' **曝光**'),'delete grapheme');
    await history(prefix,false,token);
    await history(prefix,true,'');
    const field=active.field,data='**'+word+'**';
    requireState(field.selectionStart===prefix.length&&field.selectionEnd===prefix.length,'redo caret');
    const edit={inputType:'insertText',data,bubbles:true};
    requireState(field.dispatchEvent(new InputEvent('beforeinput',{...edit,cancelable:true})),'input rejected');
    field.setRangeText(data,field.selectionStart,field.selectionEnd,'end');
    field.dispatchEvent(new InputEvent('input',edit));
    const live=active.node.querySelector('.inline-sheet');
    requireState(active.field===document.activeElement&&live?.querySelector('strong')?.textContent===word&&
      live.querySelector('math msup'),'no live formatting');
    key('Escape');
    await until('finished paragraph',()=>visible().some(({p})=>p.textContent.startsWith(prefix+word)&&
      p.querySelector('strong')?.textContent===word&&p.querySelector('math msup')));
    return prefix;
  }
  async function save(stage){
    const prior=documentId;
    requireState(dirty&&!!pageEdits.size,'no pending edits');
    key('s');
    await until('save '+stage,()=>documentId===prior+1&&!pendingSave&&!pageBusy&&!flow.reading);
    requireState(!dirty&&!pageEdits.size&&!state.raw,'unexpected state after save');
    await ack(stage);
  }
  async function exercise(){
    await until('initial document',()=>flow.store&&!pageBusy&&!flow.reading&&paper.querySelector('h2'));
    if(!state.inline)$('#inline').click();
    requireState(window.__rillMac&&state.large&&!state.raw&&paper.querySelector('math mfrac'),'missing rendered Mac view');
    await change(1,210,'甲🌿');
    await change(1,407,'乙🍁');
    const last=await change(-1,140,'丙🌾');
    await ack('before');
    await save('edited');
    await history(last,false,'');
    await history(last,false,token);
    await save('undo');
    await history(last,true,'');
    await history(last,true,'**丙🌾**');
    await save('redo');
    signal('complete:'+JSON.stringify({steps,manual,frames,rows,windows:[...windows],frameDelays}));
  }
  window.rillNative=message=>{
    try{
      if(message.live){
        receipts.push({undo:message.live.history?.map(a=>a.length),redo:message.live.redo?.map(a=>a.length),
          changes:message.live.patches?.length,spans:pendingSave?.live?.spans?.redo?.length});
      }
      receive(message);
      if(message.type==='error'||message.type==='draftError'||message.directoryWarning||message.status==='failed')
        throw Error(message.message||'save or draft warning');
      if(message.type==='opened'&&!started){
        started=true;
        exercise().catch(e=>signal('error:'+e.message+' '+e.stack));
      }
    }catch(e){signal('error:'+e.message)}
  };
}
