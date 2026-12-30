// Native text input owns a decoded cell. The undo stacks own Markdown.
// Anchor to the physical row in the existing document map, never to a DOM
// index, a repeated header, or a search for text shared by many rows.
const macGridHistory=(()=>{
  const enabled=desktop&&window.__rillMac===true;
  const prior=new WeakMap(),keys=new WeakMap(),runs=new WeakMap();
  const owns=input=>enabled&&input?.matches?.('#paper .grid-editor :is(input,textarea.mac-grid-lines)[data-col]')&&active?.node.contains(input);
  const selection=input=>[input.selectionStart,input.selectionEnd,input.selectionDirection];
  function remember(input,key){
    if(owns(input))prior.set(input,{value:input.value,selection:selection(input),key});
  }
  if(enabled){
    // A physical key and its matching beforeinput must both be present.
    // A one-letter paste, accessibility command or IME commit is its own edit.
    function stop(e){keys.delete(e.target);runs.delete(e.target)}
    for(const type of ['pointerdown','focusout','compositionstart','paste','cut','drop'])
      paper.addEventListener(type,stop,true);
    paper.addEventListener('keydown',e=>{
      if(!owns(e.target))return;
      if(e.key==='Shift')return;
      if(e.isComposing||e.keyCode===229||e.metaKey||e.ctrlKey||e.altKey||
          e.key.length!==1&&e.key!=='Backspace'&&e.key!=='Delete')return stop(e);
      keys.set(e.target,e.key);
    },true);
    paper.addEventListener('keyup',e=>keys.delete(e.target),true);
    paper.addEventListener('compositionstart',e=>remember(e.target),true);
    // The paper's grapheme handler can complete a multi-unit deletion
    // synchronously during capture. Snapshot the cell before that runs.
    document.addEventListener('beforeinput',e=>{
      if(composing||e.isComposing||e.defaultPrevented||!owns(e.target))return;
      const key=keys.get(e.target);
      keys.delete(e.target);
      const matched=e.inputType==='insertText'&&key===e.data||
        e.inputType==='deleteContentBackward'&&key==='Backspace'||
        e.inputType==='deleteContentForward'&&key==='Delete';
      remember(e.target,matched?key:undefined);
    },true);
  }
  // Give only adjoining keystrokes in a single visit to one cell the same
  // token. The undo stack retains neither a DOM node nor a copy of the cell.
  function typing(input,before,old,value,after){
    const last=runs.get(input);
    runs.delete(input);
    if(!before?.key||before.value!==old||after[0]!==after[1])return false;
    const [a,b]=before.selection,at=after[0],kind=before.key.length===1?'insert':before.key;
    if(kind==='insert'){
      if(at!==a+1||old.slice(0,a)+before.key+old.slice(b)!==value)return false;
    }else{
      // Use the native deletion width, including every UTF-16 unit of
      // an emoji. Selections and physical line joins stay independent.
      const count=old.length-value.length;
      if(a!==b||count<=0||at!==(kind==='Backspace'?a-count:a)||
         old.slice(at,at+count).includes('\n')||old.slice(0,at)+old.slice(at+count)!==value)return false;
    }
    const token=a===b&&last?.at===a&&last.kind===kind?last.token:{};
    runs.set(input,{at,kind,token});
    return token;
  }
  function record(input,base,source,row,old,write,edit){
    if(!owns(input)||row<0)return write();
    const before=prior.get(input);
    old=macGridLines.previous(input,old);
    prior.delete(input);
    // A standalone fragment supplies just its physical row. In a whole
    // table the Markdown separator follows row zero and has no cell.
    let at=0;
    for(let i=0;i<row+Number(row>0);i++){
      const next=source.indexOf('\n',at);
      if(next<0)return write();
      at=next+1;
    }
    const col=Number(input.dataset.col),pos=base+at;
    const after=edit?.selection??selection(input),value=edit?.value??input.value;
    const start=before?.value===old?before.selection:null;
    // Programmatic replacements (including accessibility actions) may
    // lack beforeinput. Keep the original cell even without a prior range.
    let fallback=Math.max(0,Math.min(old.length,after[0]+old.length-value.length));
    if(fallback&&/[\udc00-\udfff]/.test(old.charAt(fallback)))fallback--;
    const point=(length,range)=>[pos,pos,'none',{col,length,range}];
    const run=typing(input,before,old,value,after);
    return editCommands.record(point(old.length,start??[fallback,fallback,'none']),
      point(value.length,after),()=>write(run));
  }
  function locate(b,text,at,opt){
    const {col,length,range}=opt.historyCell;
    if(!enabled||state.raw||b.kind!=='table'&&!b.gridPart)return opt;
    const offset=at-b.start,raw={...opt,keepRange:true};
    if(offset<0||offset>=text.length||offset&&text[offset-1]!=='\n')return raw;
    const end=text.indexOf('\n',offset);
    try{
      const cell=call({op:'grid',action:'fragmentCell',text:text.slice(offset,end<0?text.length:end),col});
      if(macGridLines.display(cell.value).length!==length||range[0]<0||range[1]>length)return raw;
    }catch{return raw}
    if(b.gridPart)return {...opt,fragmentRow:at,col,selection:range};
    const line=text.slice(0,offset).split('\n').length-1;
    if(line===1)return raw;
    return {...opt,row:line?line-1:0,col,selection:range};
  }
  return {remember,owns,record,locate};
})();
