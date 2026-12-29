// Join two adjacent text blocks. Record both caret positions, including
// page-local positions, before changing the mounted source window.
(()=>{
  const mac=desktop&&window.__rillMac===true;
  function heading(block){
    if(!mac||block.kind!=='heading'||block.literal||block.end-block.start>8192)return;
    const plan=macBlocks.describe(state.text.slice(block.start,block.end),block);
    if(plan&&!plan.waiting&&/^h[1-6]$/.test(plan.tag))return plan.rows[0];
  }
  function join(event,backwards){
    if(event.defaultPrevented||!event.cancelable||event.isComposing||composing||switching||pageBusy||
       state.readOnly||state.raw||active?.field!==event.target||!active?.block||
       active.inlineEquation||streamSelection.current)return false;
    const f=active.field;
    if(f.selectionStart!==f.selectionEnd||f.selectionStart!==(backwards?0:f.value.length))return false;
    const index=blocks.indexOf(active.block);
    if(index<0)return false;
    const neighbor=state.large||state.dense?flow.adjacent(active.block,backwards):blocks[index+(backwards?-1:1)];
    if(!neighbor)return false;
    const left=backwards?neighbor:active.block,right=backwards?active.block:neighbor;
    if(left.kind!=='paragraph'&&!heading(left))return false;
    const title=heading(right);
    const structured=mac&&!backwards&&['list','quote'].includes(right.kind)&&!right.literal&&right.end-right.start<=8192;
    if(right.kind!=='paragraph'&&!structured&&(!title||backwards))return false;
    let a=left.end,b=right.start;
    const gap=state.text.slice(a,b);
    if(a>=b||!/^([ \t]*\n)+[ \t]*$/.test(gap))return false;
    const at=backwards?b:a;
    let to=a,replacement='';
    if(mac&&/^\n{4,}$/.test(gap)){
      // Even in a compressed run of empty paragraphs, one key removes
      // only one paragraph. Never erase all the off-screen line breaks.
      if(backwards)to=a=b-2;
      else b=a+2;
    }else if(structured){
      const text=state.text.slice(b,right.end),plan=macBlocks.describe(text,right);
      const quote=right.kind==='quote';
      if(!plan||!(quote?plan.tag==='blockquote':['ul','ol'].includes(plan.tag)))return false;
      if(left.start===left.end)to+=plan.rows[0].body;
      else{
        replacement=call({op:quote?'macQuoteTakeFirst':'macListTakeFirst',text});
        if(replacement==null){
          // Do not join an ambiguous subtree to the preceding text.
          event.preventDefault();return true;
        }
        b=right.end;
      }
    }else if(title){
      // Delete at the end of text adopts the left style. An empty left
      // paragraph simply disappears and the title retains its own level.
      if(left.start===left.end)to+=title.body;
      else b+=title.body;
    }
    event.preventDefault();
    editCommands.record([at,at,'none'],[to,to,'none'],()=>replaceRange(a,b,replacement));
    draw(to);
    return true;
  }
  hooks.key.push((e,key,mod)=>{
    if(mod||e.altKey||e.shiftKey||!['backspace','delete'].includes(key))return false;
    return join(e,key==='backspace');
  });
  paper.addEventListener('beforeinput',event=>{
    if(['deleteContentBackward','deleteContentForward'].includes(event.inputType))
      join(event,event.inputType==='deleteContentBackward');
  });
})();
