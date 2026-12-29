// Native text input owns a decoded cell. The undo stacks own Markdown.
// Anchor to the physical row in the existing document map, never to a DOM
// index, a repeated header, or a search for text shared by many rows.
const macGridHistory=(()=>{
  const enabled=desktop&&window.__rillMac===true;
  const prior=new WeakMap();
  const owns=input=>enabled&&input?.matches?.('#paper .grid-editor input[data-col]')&&active?.node.contains(input);
  const selection=input=>[input.selectionStart,input.selectionEnd,input.selectionDirection];
  function remember(input){
    if(owns(input))prior.set(input,{value:input.value,selection:selection(input)});
  }
  if(enabled){
    paper.addEventListener('compositionstart',e=>remember(e.target),true);
    paper.addEventListener('beforeinput',e=>{
      if(!composing&&!e.isComposing)remember(e.target);
    },true);
  }
  function record(input,base,source,row,old,write){
    if(!owns(input)||row<0)return write();
    const before=prior.get(input);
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
    const after=selection(input);
    const start=before?.value===old?before.selection:null;
    // Programmatic replacements (including accessibility actions) may
    // lack beforeinput. Keep the original cell even without a prior range.
    let fallback=Math.max(0,Math.min(old.length,after[0]+old.length-input.value.length));
    if(fallback&&/[\udc00-\udfff]/.test(old.charAt(fallback)))fallback--;
    const point=(length,range)=>[pos,pos,'none',{col,length,range}];
    return editCommands.record(point(old.length,start??[fallback,fallback,'none']),
      point(input.value.length,after),write);
  }
  function locate(b,text,at,opt){
    const {col,length,range}=opt.historyCell;
    if(!enabled||state.raw||b.kind!=='table'&&!b.gridPart)return opt;
    const offset=at-b.start,raw={...opt,keepRange:true};
    if(offset<0||offset>=text.length||offset&&text[offset-1]!=='\n')return raw;
    const end=text.indexOf('\n',offset);
    try{
      const cell=call({op:'grid',action:'fragmentCell',text:text.slice(offset,end<0?text.length:end),col});
      if(cell.value.length!==length||range[0]<0||range[1]>length)return raw;
    }catch{return raw}
    if(b.gridPart)return {...opt,fragmentRow:at,col,selection:range};
    const line=text.slice(0,offset).split('\n').length-1;
    if(line===1)return raw;
    return {...opt,row:line?line-1:0,col,selection:range};
  }
  return {remember,owns,record,locate};
})();
