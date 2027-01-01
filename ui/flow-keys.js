// A 64 KiB page is cut between Unicode scalars, not necessarily graphemes.
// Neither a field nor a window beginning halfway through a flag knows
// which regional indicators form a pair. Read both neighbours before
// choosing a deletion range, including for mobile beforeinput events.
function incompleteWindowCluster(text,range,head,tail){
  const [a,b]=range;
  if(tail&&b===text.length||head&&!a)return true;
  if(!head||text.charCodeAt(0)<128)return false;
  // A leading joiner or combining sequence can attach the next glyph to
  // a base on the previous page. RI parity spans an entire flag sequence.
  return a===graphemeAt(text,0)[1]||
    /^\p{Regional_Indicator}/u.test(text)&&/^\p{Regional_Indicator}+$/u.test(text.slice(0,a));
}
const deferWindowDeletion=(()=>{
  let pending=null;
  function refuse(){
    notify('无法确认完整字符的边界，未删除。请明确选择要删除的文字。');
    return true;
  }
  return function(field,left){
    if(!state.large||active?.field!==field||active.inlineEquation||streamSelection.current||
        field.selectionStart!==field.selectionEnd)return false;
    const start=field.selectionStart,pos=active.start+start;
    const index=left?pos-1:pos;
    const store=flow.store,{pieces,total}=store;
    const text=state.text,head=pieces[0].page>0,tail=pieces.at(-1).page<total-1;
    if(!head&&!tail||index<0&&!head||index>=text.length&&!tail)return false;
    // Interior ASCII surrounded by ASCII cannot depend on another page.
    if(text.charCodeAt(index-1)<128&&text.charCodeAt(index)<128&&text.charCodeAt(index+1)<128)
      return false;
    const range=graphemeAt(text,index);
    if(range&&!incompleteWindowCluster(text,range,head,tail)){
      if(range[1]-range[0]>4096)return refuse();
      return false;
    }
    if(switching||composing||pageBusy||state.readOnly||field!==document.activeElement||
       field.value!==text.slice(active.start,active.end))return true;
    if(pending?.left===left&&pending.valid()){
      // Bound key-repeat work per read. Each accepted key remains its own
      // history entry, even if several of them arrived before the first read.
      if(pending.count<32)pending.count++;
      return true;
    }
    pending?.cancel();
    const owner=active,raw=state.raw,controller=new AbortController();
    const task=pending={left,count:1,valid,cancel};
    function valid(){
      return pending===task&&owner===active&&flow.store===store&&text===state.text&&raw===state.raw&&
        !switching&&!composing&&!state.readOnly&&!pageBusy&&!streamSelection.current&&
        field===document.activeElement&&start===field.selectionStart&&start===field.selectionEnd&&
        field.value===text.slice(owner.start,owner.end);
    }
    function cancel(){
      if(pending===task)pending=null;
      controller.abort();
    }
    const opts={capture:true,signal:controller.signal};
    for(const name of ['blur','input','compositionstart'])field.addEventListener(name,cancel,opts);
    document.addEventListener('pointerdown',cancel,opts);
    document.addEventListener('selectionchange',()=>{if(!valid())cancel()},opts);
    document.addEventListener('keydown',e=>{
      if(e.key!==(left?'Backspace':'Delete')||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey)cancel();
    },opts);
    flow.readDeletion(store.point(pos),(body,at,missingLeft,missingRight)=>{
      if(!valid())return;
      cancel();
      const edits=[];
      for(let i=0;i<task.count;i++){
        const r=graphemeAt(body,left?at-1:at);
        if(!r)break;
        const [a,b]=r;
        if(b-a>4096||incompleteWindowCluster(body,r,missingLeft,missingRight)){refuse();return}
        edits.push({at,a,b});
        at=a;
        if(i+1<task.count)body=body.slice(0,a)+body.slice(b);
      }
      if(!edits.length)return;
      return ()=>{
        for(const {at,a,b} of edits)
          editCommands.record([at,at,'none'],[a,a,'none'],()=>replaceRange(a,b,''));
        draw(at);
      };
    }).finally(cancel);
    return true;
  };
})();

// A final LF may already be in this page while the first character
// following it is still in flight. Keep the old caret as the anchor:
// binding page+1 at offset zero would ignore indentation and columns.
function macReadStep(key,at,body,first,last,total){
  if(key==='arrowright'||key==='arrowdown'){
    if(last+1<total&&(at===body.length||at===body.length-1&&body[at]==='\n'))
      return {page:last+1,key:key==='arrowright'?'ArrowRight':'ArrowDown'};
  }else if((key==='arrowleft'||key==='arrowup')&&!at&&first>0)
    return {page:first-1,key:key==='arrowleft'?'ArrowLeft':'ArrowUp'};
}
function macStepOutside(key){
  if(!state.large||!desktop||window.__rillMac!==true||state.readOnly||state.raw||
     !active?.field||active.field!==document.activeElement||streamSelection.current)return false;
  const {pieces,total}=flow.store;
  const left=key==='arrowleft'||key==='arrowup';
  const macStep=macReadStep(key,left?active.start:active.end,state.text,pieces[0].page,pieces.at(-1).page,total);
  if(!macStep)return false;
  flow.jump(flow.cursor(),undefined,true,undefined,{macStep});
  return true;
}

// Native fields own selection inside their block. Cross a virtual boundary
// using document offsets so that Backspace can never delete an unmounted span.
function flowBoundary(key,field){
  if((!state.large&&!state.dense)||field.selectionStart!==field.selectionEnd)return false;
  const left=['arrowleft','arrowup','backspace'].includes(key);
  const right=['arrowright','arrowdown','delete'].includes(key);
  if(!left&&!right||left&&field.selectionStart||right&&field.selectionEnd!==field.value.length&&
     !(key!=='delete'&&active.block.kind==='heading'&&active.start+field.selectionEnd===macBlocks.last(active.block)))return false;
  if((key==='backspace'||key==='delete')&&deferWindowDeletion(field,left))return true;
  if(macStepOutside(key))return true;
  const at=left?active.start:active.end;
  if(left&&at===0||right&&at===state.text.length){
    const {pieces,total}=flow.store;
    const page=left?pieces[0].page-1:pieces.at(-1).page+1;
    if(page>=0&&page<total){
      const target={page,offset:left?Number.MAX_SAFE_INTEGER:0};
      flow.jump(target);
    }
    return true;
  }
  // In source mode both fragments meet at the same caret offset. In
  // Markdown mode the next block may have an intervening line separator.
  const other=state.raw?null:flow.adjacent(active.block,left);
  const edge=other?(left?other.end:other.start):at;
  if(key!=='backspace'&&key!=='delete'){
    if(macRule.pick(other))return true;
    const dest=other?(left?macBlocks.last(other):macBlocks.first(other)):edge;
    draw(dest,dest,{left});
    return true;
  }
  let a=Math.min(at,edge),b=Math.max(at,edge);
  // Source fields meet at the same offset. A gap in the mounted blocks
  // belongs to off-screen text, never to a Markdown paragraph separator.
  if(a===b||!/^([ \t]*\n)+[ \t]*$/.test(state.text.slice(a,b))){
    // Keep grapheme clusters intact, including variation selectors, skin
    // tones, combining marks and emoji linked by zero-width joiners.
    [a,b]=graphemeAt(state.text,left?at-1:at);
  }
  editCommands.record([at,at,'none'],[a,a,'none'],()=>replaceRange(a,b,''));
  draw(a);
  return true;
}
