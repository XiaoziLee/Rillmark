// The native textarea still owns composition, selection and history.
// Only real delimiter rows and a shared line break may be clipped.
function installMacFence(highlight){
  if(!desktop||window.__rillMac!==true||!CSS.supports('height','1lh'))return;
  const supported=(text,info)=>info&&info.body<info.close&&info.body<=20&&
    text.length-info.close<=12&&text.length<=65536&&!text.startsWith(' ')&&
    !text.slice(0,info.body).includes('\t')&&!/^(math|mermaid|sequence|flow)$/i.test(info.language);
  installMacCodeArrows(layout);
  function layout(text,block){
    const part=block.literal;
    if(!part){
      const info=completeFence(text);
      return supported(text,info)?info:null;
    }
    // The enclosing document supplies these bounds. An inner example in
    // a larger fence must never gain its own opener or language selector.
    const {prefix,suffix,language}=part;
    if(text.length>65536||!text.startsWith(prefix)||!text.endsWith(suffix)||
       prefix.length>20||suffix.length>12||/[\t]/.test(prefix+suffix))return;
    const body=prefix.length,close=text.length-suffix.length;
    const separator=text[close-1]==='\n';
    if(body>=close||suffix&&!separator)return;
    const bodyEnd=close-Number(separator);
    return {language,body,bodyEnd,close};
  }
  // Pointer activation, Escape and history rebuild the DOM. Remember only
  // coordinates, never a reference to an unmounted page or its contents.
  const pans=new Map();
  const mirrored=new WeakMap();
  let openerLines=new WeakMap();
  resetHooks.push(()=>pans.clear());
  function address(b){
    const origin=b.literal?.codeOrigin,start=origin?.blockStart??b.start;
    if(!state.large)return start;
    if(origin){
      // The same opener may be inside one read window and precede the
      // next. Match its physical line with the scanner's carried line.
      let line=origin.blockLine;
      if(!origin.carried){
        const head=flow.store.pieces[0].page;
        const old=openerLines.get(origin);
        if(old?.head===head&&old.start===start)line=old.line;
        else{
          line=head?flow.cachedContext(head)?.line:1;
          if(line){
            for(let i=0;i<start;i++)if(state.text[i]==='\n')line++;
            openerLines.set(origin,{head,start,line});
          }
        }
      }
      if(Number.isSafeInteger(line)&&line>0)return 'code/'+line;
    }
    const {page,offset}=flow.store.point(start);
    return page+'/'+offset;
  }
  // Two identical code samples still have independent viewports. Translate
  // later positions by the same splice as the text, including undo/redo.
  hooks.splice.push((at,cut,add)=>{
    if(state.large){openerLines=new WeakMap();return}
    if(!pans.size)return;
    const old=Array.from(pans);
    pans.clear();
    for(const [start,x] of old){
      if(start<at)pans.set(start,x);
      else if(start>=at+cut)pans.set(start+add-cut,x);
    }
  });
  function mirror(view,x){
    if(view.scrollLeft===x)return;
    view.scrollLeft=x;
    // A shorter section can clamp the offset. Its delayed scroll event
    // must never drag the longer sections back to its own right edge.
    mirrored.set(view,view.scrollLeft);
  }
  function remember(b,view,pointer=false){
    if(!view.isConnected||!b.node?.classList.contains('fence-scroll'))return;
    const x=Math.max(0,view.scrollLeft),previous=mirrored.get(view);
    mirrored.delete(view);
    if(!pointer&&previous===x||!x&&!pans.size)return;
    const key=address(b);
    if((pans.get(key)??0)===x)return;
    pans.delete(key);
    if(x>0)pans.set(key,x);
    if(pans.size>32)pans.delete(pans.keys().next().value);
    const origin=b.literal?.codeOrigin;
    if(!origin)return;
    for(const row of blocks){
      const other=row.literal?.codeOrigin;
      if(row===b||!other||other.blockStart!==origin.blockStart||other.carried!==origin.carried||
         !row.node?.classList.contains('fence-scroll'))continue;
      if(row===active?.block&&active.field)mirror(active.field,x);
      const pre=row.node.querySelector('pre');
      if(pre)mirror(pre,row===active?.block&&active.field?active.field.scrollLeft:x);
    }
  }
  hooks.mount.push((node,b)=>{
    if(b.kind!=='code'||b.end-b.start>65536)return;
    if(b.literal){
      if(!node.classList.contains('mac-code-part'))return;
    }else{
      const text=state.text.slice(b.start,b.end);
      if(!supported(text,completeFence(text)))return;
      node.classList.add('mac-code-reading');
    }
    const pre=node.querySelector('pre');
    if(!pre)return;
    const save=()=>remember(b,pre);
    pre.addEventListener('scroll',save);
    pre.addEventListener('pointerdown',()=>remember(b,pre,true));
    if(pans.size&&node.classList.contains('fence-scroll')){
      const key=address(b),x=pans.get(key);
      if(x)requestAnimationFrame(()=>{
        if(pre.isConnected&&!pre.scrollLeft&&node.classList.contains('fence-scroll')&&pans.get(key)===x)mirror(pre,x);
      });
    }
  });
  // A programmatic selection in a textarea does not reliably pan WebKit.
  // On a jump or a history replay, measure the actual colored text, not a
  // wrapping prose mirror. Ordinary scrolling must never snap to the caret.
  function showCodeCaret(node,field){
    if(composing||!node.classList.contains('mac-code-body'))return;
    const layer=node.querySelector('.mac-code-layer'),text=field.value;
    if(layer?.source!==text)return;
    const at=field.selectionDirection==='backward'?field.selectionStart:field.selectionEnd;
    let offset=at-layer.start;
    if(offset<0)return;
    const walker=document.createTreeWalker(layer,NodeFilter.SHOW_TEXT),range=document.createRange();
    // A trailing empty line has no glyph in the layer. WebKit may report
    // a collapsed range at the far end of the preceding line instead.
    const blank=text[at-1]==='\n'&&text[at]==='\n';
    for(let leaf=blank?null:walker.nextNode();leaf;leaf=walker.nextNode()){
      if(offset>leaf.length){offset-=leaf.length;continue}
      range.setStart(leaf,offset);range.collapse(true);
      const box=Array.from(range.getClientRects()).at(-1);
      if(!box?.height)break;
      if(node.classList.contains('fence-scroll')){
        const view=field.getBoundingClientRect(),x=box.left-view.left;
        if(x<1||x>view.width-2){
          const left=field.scrollLeft+x;
          field.scrollLeft=left<view.width/2?0:left-(x<1?14:view.width-14);
          layer.scrollLeft=field.scrollLeft;
          remember(active.block,field);
        }
      }
      return box;
    }
    if(node.classList.contains('fence-scroll')&&text[at-1]==='\n')
      layer.scrollLeft=field.scrollLeft=0;
    const y=caretY(field),half=parseFloat(getComputedStyle(field).lineHeight)/2;
    return {top:y-half,bottom:y+half};
  }
  function paint(field){
    if(field!==active?.field||active.block.kind!=='code'||
       state.raw||composing)return;
    const node=active.node,text=field.value,info=layout(text,active.block);
    const fresh=!active.macFence;
    if(fresh){
      const block=active.block;
      active.macFence=()=>paint(field);
      active.macFenceBounds=()=>layout(field.value,block);
      active.showCodeCaret=()=>showCodeCaret(node,field);
      // The real field owns selection, trackpad gestures and the native
      // caret. Only move the colored text. Numbers stay fixed at the left.
      field.addEventListener('scroll',()=>{
        const view=node.querySelector('.mac-code-layer');
        if(!view)return;
        remember(block,field);
        if(view.scrollLeft!==field.scrollLeft)view.scrollLeft=field.scrollLeft;
      });
      field.addEventListener('keydown',e=>{
        if(e.key==='Escape'&&node.classList.contains('mac-code-body'))remember(block,field);
      });
    }
    let layer=node.querySelector('.mac-code-layer');
    if(!info||field.selectionStart<info.body||field.selectionEnd>info.bodyEnd){
      layer?.remove();node.classList.remove('mac-code-body');return;
    }
    if(layer?.source===text)return;
    if(!layer){
      layer=document.createElement('pre');
      layer.className='mac-code-layer';
      layer.setAttribute('aria-hidden','true');
      field.before(layer);
    }
    const code=document.createElement('code');
    code.textContent=text.slice(info.body,info.bodyEnd);
    if(info.language)highlight(code,info.language,{chars:65536,spans:4096});
    layer.replaceChildren(code);
    layer.source=text;
    layer.start=info.body;
    if(active.block.literal){
      const rows=Number(info.close<text.length)+Number(text.endsWith('\n'));
      node.style.setProperty('--part-head',info.body?'1lh':'0px');
      node.style.setProperty('--part-tail',rows+'lh');
    }
    node.classList.add('mac-code-body');
    node.classList.toggle('mac-code-eol',text.endsWith('\n'));
    if(node.classList.contains('fence-scroll')){
      if(fresh&&pans.size)mirror(field,pans.get(address(active.block))??0);
      layer.scrollLeft=field.scrollLeft;
    }
  }
  hooks.update.push(paint);
  // A terminal newline may separate two visual sections of one program.
  // Replan both lines immediately, so typing after Delete continues in
  // the joined line instead of leaving an invisible break until Escape.
  function join(at){
    editCommands.record([at,at,'none'],[at,at,'none'],()=>replaceRange(at,at+1,''));
    draw(at);
  }
  function joinPart(field,info){
    const {block}=active;
    if(!block.literal||info.close!==field.value.length||info.bodyEnd!==info.close-1||
       field.selectionStart!==info.bodyEnd)return false;
    const at=active.start+info.bodyEnd;
    if(state.text[at]!=='\n')return false;
    const next=flow.adjacent(block,false);
    if(next?.kind==='code'&&next.literal&&!next.literal.prefix&&next.start===at+1){
      if(next.literal.suffix&&next.end-next.start===next.literal.suffix.length)draw(next.start);
      else join(at);
      return true;
    }
    if(!state.large||next)return false;
    const store=flow.store,origin=block.literal.codeOrigin;
    if(store.pieces.at(-1).page>=store.total-1)return false;
    // At a disk edge the next physical line has not been read. Resolve
    // it before deleting a newline. A later edit or move cancels the read.
    const source=state.text;
    flow.readDeletion(store.point(at),(body,pos,_head,tail)=>{
      if(active?.field!==field||document.activeElement!==field||source!==state.text||
         state.raw||state.readOnly||switching||field.selectionStart!==info.bodyEnd||
         field.selectionEnd!==info.bodyEnd||body[pos]!=='\n')return;
      const end=body.indexOf('\n',pos+1);
      const line=body.slice(pos+1,end<0?body.length:end);
      const marker=/^ {0,3}(~{3,}|\x60{3,})[ \t]*$/.exec(line)?.[1];
      if(end<0&&tail||!origin)return ()=>draw(pos);
      if(marker&&marker[0]===origin.marker&&marker.length>=origin.width)return ()=>draw(pos+1);
      return ()=>join(pos);
    });
    return true;
  }
  // A deletion at the body boundary must not silently join the code with
  // a hidden delimiter. First expose that line, leaving all bytes intact.
  document.addEventListener('beforeinput',event=>{
    const field=event.target;
    if(!active?.macFence||field!==active.field||!active.node.classList.contains('mac-code-body')||
       !event.cancelable||event.defaultPrevented||event.isComposing||composing||state.readOnly||switching||pageBusy||
       field.selectionStart!==field.selectionEnd||!event.inputType.startsWith('delete'))return;
    const info=layout(field.value,active.block);
    if(!info)return;
    if(event.inputType==='deleteContentForward'&&joinPart(field,info)){
      event.preventDefault();return;
    }
    const back=info.body>0&&event.inputType.endsWith('Backward')&&field.selectionStart===info.body;
    if(!back&&!(info.close<field.value.length&&event.inputType.endsWith('Forward')&&field.selectionStart===info.bodyEnd))return;
    event.preventDefault();
    const pos=back?info.body-1:info.close;
    field.setSelectionRange(pos,pos);markCaret();paint(field);resize(field);
  },true);
  document.addEventListener('selectionchange',()=>active?.macFence?.());
  paper.addEventListener('compositionstart',e=>{
    if(active?.macFence&&active.field===e.target)active.node.classList.add('mac-code-marked');
  },true);
  paper.addEventListener('compositionend',e=>{
    if(active?.macFence&&active.field===e.target)active.node.classList.remove('mac-code-marked');
  },true);
}
