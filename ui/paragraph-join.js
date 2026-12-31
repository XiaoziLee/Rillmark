// Join two adjacent text blocks. Record both caret positions, including
// page-local positions, before changing the mounted source window.
(()=>{
  const mac=desktop&&window.__rillMac===true;
  function heading(block){
    if(!mac||block.kind!=='heading'||block.literal||block.end-block.start>8192)return;
    const plan=macBlocks.describe(state.text.slice(block.start,block.end),block);
    if(plan&&!plan.waiting&&/^h[1-6]$/.test(plan.tag))return plan.rows[0];
  }
  function removeRule(event,left,right,backwards){
    const rule=backwards?left:right,prose=backwards?right:left;
    if(rule.kind!=='rule'||sourceFragment(rule)||prose.kind!=='paragraph'||sourceFragment(prose)||
       projectContents.isMarker(state.text,prose))return false;
    const gap=state.text.slice(left.end,right.start);
    if(!/^\n(?:[ \t]*\n)?$/.test(gap))return false;
    event.preventDefault();
    // At the start of a paragraph Backspace removes the line but keeps
    // the paragraphs distinct. A forward Delete joins plain prose only.
    const at=backwards?right.start:left.end;
    const from=backwards?left.start:left.end;
    let end=backwards?right.start:right.end;
    if(!backwards){
      const next=state.dense||state.large?flow.adjacent(rule,false):blocks[blocks.indexOf(rule)+1];
      if(next?.kind==='paragraph'&&!sourceFragment(next)&&!projectContents.isMarker(state.text,next)&&
         /^\n(?:[ \t]*\n)?$/.test(state.text.slice(end,next.start)))end=next.start;
    }
    editCommands.record([at,at,'none'],[from,from,'none'],()=>replaceRange(from,end,''));
    draw(from);
    return true;
  }
  function join(event,backwards){
    if(event.defaultPrevented||!event.cancelable||event.isComposing||composing||switching||pageBusy||
       state.readOnly||state.raw||active?.field!==event.target||!active?.block||
       active.inlineEquation||streamSelection.current)return false;
    const f=active.field;
    if(f.selectionStart!==f.selectionEnd)return false;
    const edge=backwards?0:macBlocks.last(active.block)-active.start;
    const closing=mac&&!backwards&&active.block.kind==='heading'&&edge<f.value.length;
    if(f.selectionStart!==(backwards?0:closing?edge:f.value.length))return false;
    // A failed join must never let the native textarea delete the first
    // character of a hidden underline or trailing hash run.
    const skip=()=>{if(closing)event.preventDefault();return closing};
    const index=blocks.indexOf(active.block);
    if(index<0)return skip();
    const neighbor=state.large||state.dense?flow.adjacent(active.block,backwards):blocks[index+(backwards?-1:1)];
    if(!neighbor)return skip();
    const left=backwards?neighbor:active.block,right=backwards?active.block:neighbor;
    if(mac&&removeRule(event,left,right,backwards))return true;
    if(mac&&!backwards&&left.kind==='quote'&&!sourceFragment(left)&&!left.quotePart?.after&&
       right.start>left.end&&/^[ \t\n]+$/.test(state.text.slice(left.end,right.start))){
      // A generic disk-window Delete removes the gap verbatim. If the
      // next block cannot be adopted safely, keep its boundary intact.
      event.preventDefault();
      macQuotes.append(left,right,heading(right));
      return true;
    }
    const head=heading(left);
    if(left.kind!=='paragraph'&&!head)return skip();
    const title=heading(right);
    const structured=mac&&!backwards&&['list','quote'].includes(right.kind)&&!right.literal&&right.end-right.start<=8192;
    if(right.kind!=='paragraph'&&!structured&&(!title||backwards))return skip();
    let a=left.end,b=right.start;
    const gap=state.text.slice(a,b);
    if(a>=b||!/^([ \t]*\n)+[ \t]*$/.test(gap))return skip();
    const visible=head?left.start+head.end:a;
    const suffix=state.text.slice(visible,a);
    const at=backwards?b:visible;
    let to=visible,replacement='',order;
    if(mac&&/^\n{4,}$/.test(gap)){
      // Even in a compressed run of empty paragraphs, one key removes
      // only one paragraph. Never erase all the off-screen line breaks.
      if(backwards)to=a=b-2;
      else b=a+2;
    }else if(structured){
      const text=state.text.slice(b,right.end),plan=macBlocks.describe(text,right);
      const quote=right.kind==='quote';
      if(!plan||!(quote?plan.tag==='blockquote':['ul','ol'].includes(plan.tag)))return skip();
      if(left.start===left.end)to+=plan.rows[0].body;
      else{
        const item=quote?null:macListStarts.pull(right,plan,text);
        const end=quote?macQuotes.firstEnd(right):item?.end;
        order=item?.order;
        replacement=quote&&end!=null?call({op:'macQuoteTakeFirst',text:state.text.slice(b,end)}):item?.value;
        if(replacement==null){
          // Do not join an ambiguous subtree to the preceding text.
          event.preventDefault();return true;
        }
        if(suffix){
          const line=replacement.indexOf('\n'),end=line<0?replacement.length:line;
          replacement=replacement.slice(0,end)+suffix+replacement.slice(end);
          a=visible;
        }
        b=end;
      }
    }else if(title){
      // Delete at the end of text adopts the left style. An empty left
      // paragraph simply disappears and the title retains its own level.
      if(left.start===left.end)to+=title.body;
      else if(suffix||b+title.end<right.end){
        a=visible;
        replacement=state.text.slice(b+title.body,b+title.end)+suffix;
        b=right.end;
      }else b+=title.body;
    }else if(suffix){
      // Move just the first physical line across the closing marker.
      // All following lines and their original endings stay in place.
      const next=state.text.slice(b,Math.min(right.end,b+8193)).split('\n',1)[0];
      if(next.length>8192||sourceFragment(right)||projectContents.isMarker(state.text,right)){
        event.preventDefault();return true;
      }
      a=visible;b+=next.length;
      replacement=next+suffix;
    }
    event.preventDefault();
    editCommands.record([at,at,'none'],[to,to,'none'],()=>structured?
      macListStarts.replace(a,b,replacement,order):replaceRange(a,b,replacement));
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
