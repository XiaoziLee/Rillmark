// A hidden paragraph or item marker is one selectable break. Keep the
// native field in source coordinates, with a fixed anchor in either direction.
const macRanges=(()=>{
  const enabled=desktop&&window.__rillMac===true;
  // Use existing, independently parsed blocks. Reinterpreting the whole
  // selection as one Markdown fragment can turn a paragraph into a list
  // continuation or a second heading into part of the first heading.
  function layout(block,value){
    if(!enabled||state.raw||state.readOnly||sourceFragment(block)||value.length>8192)return;
    if(block.macRange)return block.macRange.source===value?block.macRange:undefined;
    const plan=macBlocks.describe(value,block);
    if(plan)return plan;
    if(block.kind==='paragraph'&&!value.includes('\n')&&!projectContents.isMarker(state.text,block))
      return {tag:'p',rows:[{start:0,body:0,end:value.length}]};
  }
  function section(block){
    if(!block||block.listPart||block.quotePart||block.end-block.start>8192||
       /<(?:video|audio|pre|table|button)\b|footnote-ref/.test(block.html||''))return;
    // A range spanning an illustration must reproject the same picture
    // for every occurrence. Never treat the missing-file label as text.
    if(/<img\b|image-missing/.test(block.html||'')){
      if(!supports(block)||sourceFragment(block)||block.node?.querySelector('a :is(img,.image-missing)'))return;
      const text=state.text.slice(block.start,block.end);
      if(block.node?.isConnected&&!verifiedMacPictures(block,text)?.length)return;
    }
    const plan=layout(block,state.text.slice(block.start,block.end));
    if(plan&&!plan.alert&&!plan.note&&!plan.waiting&&!plan.draft&&!plan.suffix&&
       !plan.rows.some(row=>row.draft))return plan;
  }
  function adjacent(a,b){
    return b.start>a.end&&b.start-a.end<=2&&b.end-a.start<=8192&&
      /^\n{1,2}$/.test(state.text.slice(a.end,b.start));
  }
  function combine(items,a,b){
    if(!enabled||state.raw||state.readOnly||a>=b||b-a>8192)return;
    const first=items.findIndex(it=>it.start<=a&&a<=it.end);
    if(first<0||items[first].end>=b)return;
    const start=items[first].start,parts=[],rows=[];
    for(let i=first;i<items.length&&i-first<64;i++){
      const block=items[i],base=block.start-start;
      if(i>first&&!adjacent(items[i-1],block))return;
      const plan=section(block);
      if(!plan||plan.parts||rows.length+plan.rows.length>256)return;
      const part={...plan,rows:plan.rows.map(r=>({...r,start:r.start+base,body:r.body+base,end:r.end+base,
        list:r.list&&{...r.list,start:r.list.start+base,end:r.list.end+base}}))};
      parts.push(part);
      rows.push(...macBlocks.visible(part));
      if(block.end<b)continue;
      // Both endpoints must refer to visible text or a true writing
      // boundary. Explicit source ranges inside a marker remain raw.
      if(![a,b].every(pos=>rows.some(row=>row.body<=pos-start&&pos-start<=row.end)))return;
      const end=block.end,source=state.text.slice(start,end);
      const members=items.slice(first,i+1);
      items.splice(first,parts.length,{start,end,kind:'paragraph',html:'',macRange:{source,rows,parts,members}});
      return true;
    }
  }
  // Joining the first task to prose can leave a child task on the
  // next line. Keep it as a separate list while the candidate is pending.
  // Use the known row tree, since a newly orphaned item may still have
  // two spaces of indentation and no longer has a parent in this view.
  function markedList(range,a,b){
    const first=range.parts[0],last=range.parts.at(-1);
    if(!list(last))return;
    const left=first.rows.findIndex(row=>row.body<=a&&a<=row.end);
    const right=last.rows.findIndex(row=>row.body<=b&&b<=row.end);
    if(left<0||right<0||right===last.rows.length-1)return;
    const next=last.rows[right+1],delta=b-a;
    if(next.continuation||next.body===next.start)return;
    const leading=first.rows.slice(0,left);
    leading.push({...first.rows[left],end:last.rows[right].end-delta});
    let base=next.level;
    const trailing=[];
    for(const row of last.rows.slice(right+1)){
      base=Math.min(base,row.level);
      const level=row.level-base;
      if(!level&&!row.continuation&&(row.number==null)!==(next.number==null))return;
      trailing.push({...row,start:row.start-delta,body:row.body-delta,end:row.end-delta,
        level,restart:level>0&&row.restart});
    }
    return {rows:[...leading,...trailing],parts:[{...first,rows:leading},
      {tag:next.number==null?'ul':'ol',rows:trailing}]};
  }
  function outside(block,left){
    const i=blocks.indexOf(block);
    if(i<0||!section(block))return;
    const other=state.dense||state.large?flow.adjacent(block,left):blocks[i+(left?-1:1)];
    if(!other||!(left?adjacent(other,block):adjacent(block,other)))return;
    const plan=section(other);
    if(!plan)return;
    const edge=macBlocks.visible(plan).at(left?-1:0);
    if(edge)return other.start+(left?edge.end:edge.body);
  }
  function selectable(path,a,b){
    if(path.length!==1)return combine(path,a,b);
    const block=path[0],plan=section(block);
    return !!plan&&[a,b].every(pos=>macBlocks.visible(plan).some(row=>
      block.start+row.body<=pos&&pos<=block.start+row.end));
  }
  // Validate the whole path before taking a pointer selection. In
  // particular, a hidden URL, an unknown hit or an unmounted section
  // must not make a nearby block's end the new deletion boundary.
  function take(event,anchor,focus){
    if(!enabled||anchor==null||focus==null||focus===anchor||!event.cancelable||event.defaultPrevented||
       state.raw||state.large||state.readOnly||composing||switching||pageBusy||active?.inlineEquation||
       streamSelection.current||Math.abs(anchor-focus)>8192)return false;
    const a=Math.min(anchor,focus),b=Math.max(anchor,focus);
    const path=blocks.filter(it=>it.end>=a&&it.start<=b).flatMap(it=>it.macRange?.members??it);
    if(!selectable(path,a,b))return false;
    getSelection().removeAllRanges();
    return select(event,anchor,focus);
  }
  // The DOM order inside a fraction bears no relationship to the TeX
  // spelling. Select on the near side of the whole verified expression.
  function formulaHit(block,math,x){
    // A live sheet also owns independently editable footnote definitions.
    // The prose restriction only applies to a hit in a different block.
    if(!enabled||!state.inline||state.raw||!block?.node?.contains(math)||
       active?.block!==block&&!supports(block))return;
    const rect=math.getBoundingClientRect();
    if(!rect.width||!rect.height)return;
    const right=x-rect.left>=rect.width/2;
    let offset;
    if(active?.block===block){
      const run=localInline.mathRange(math);
      if(run)offset=right?run.end:run.start;
    }else{
      const source=state.text.slice(block.start,block.end);
      const span=inlineFormulaSpans(block,source)?.find(row=>row.node===math);
      if(span)offset=right?span.to:span.from;
    }
    if(offset==null)return;
    const node=math.parentNode,local=Array.prototype.indexOf.call(node.childNodes,math)+Number(right);
    return {node,local,at:block.start+offset};
  }
  function pictureHit(block,slot,x){
    if(state.raw||!supports(block)||!block.node?.contains(slot)||slot.closest('a,button')||
       block.end-block.start>8192)return;
    const rect=slot.getBoundingClientRect();
    if(!rect.width||!rect.height)return;
    const text=state.text.slice(block.start,block.end);
    let run;
    if(active?.block===block){
      const box=slot.closest('.inline-typeset-image');
      const layout=box?.closest('.inline-sheet')?.layout;
      if(layout?.source!==text||active.field?.value!==text||!layout.runs.includes(box.picture))return;
      const img=slot.restoreImage??slot;
      run=box.picture;
      if(run.image.path!==img.dataset.path||run.image.alt!==img.alt)return;
    }else run=verifiedMacPictures(block,text)?.find(p=>p.node===slot)?.run;
    if(!run)return;
    const right=x-rect.left>=rect.width/2,node=slot.parentNode;
    return {node,local:Array.prototype.indexOf.call(node.childNodes,slot)+Number(right),
      at:block.start+(right?run.end:run.start)};
  }
  // A drag leaving the block must keep a Markdown label and its hidden
  // destination together. Clicks and drags inside the label stay native.
  function linkHit(block,link,x,y){
    if(state.raw||!supports(block)||sourceFragment(block)||block.end-block.start>8192||
       !block.node?.contains(link)||link.querySelector('img,math,.image-missing')||
       !link.textContent||getComputedStyle(link).direction!=='ltr')return;
    const text=state.text.slice(block.start,block.end);
    const editing=active?.block===block;
    const root=editing?link.closest('.inline-sheet'):block.node;
    if(!root||editing&&(root.layout?.source!==text||active.field?.value!==text))return;
    const layout=editing?root.layout:macBlocks.readerMap(block,text,true);
    const runs=layout?.runs?.filter(r=>r.tag==='a'&&r.target);
    const nodes=root.querySelectorAll('a:is([data-external],[data-document],[data-heading])');
    if(!runs||runs.length!==nodes.length)return;
    let run;
    for(const [i,a] of nodes.entries()){
      const {kind,value,tip}=runs[i].target;
      if(a.dataset[kind]!==value||a.title!==tip)return;
      if(a===link)run=runs[i];
    }
    if(!run||run.body===run.start&&run.tail===run.end)return;
    const rects=[...link.getClientRects()].filter(r=>r.width&&r.height);
    const row=rects.find(r=>x>=r.left-1&&x<=r.right+1&&y>=r.top-1&&y<=r.bottom+1);
    if(!row)return;
    const width=rows=>rows.reduce((sum,r)=>sum+r.width,0);
    const right=width(rects.slice(0,rects.indexOf(row)))+x-row.left>=width(rects)/2;
    const node=link.parentNode,local=Array.prototype.indexOf.call(node.childNodes,link)+Number(right);
    return {node,local,at:block.start+(right?run.end:run.start)};
  }
  function readerHit(event){
    if(!enabled||state.large||state.raw||state.readOnly||composing||switching||pageBusy)return;
    const {clientX:x,clientY:y}=event;
    // A live paragraph may own pointer capture even when the pointer
    // is over another block. Use the actual glyph under the pointer.
    const target=document.elementFromPoint(x,y);
    if(!target||!paper.contains(target)||active?.node.contains(target)||
       target.closest('input,button,textarea,.grid-editor'))return;
    const b=blocks.find(it=>it.node?.contains(target));
    if(!section(b))return;
    const link=target.closest('a');
    if(link)return linkHit(b,link,x,y);
    const slot=target.closest('img,.image-missing');
    if(slot)return pictureHit(b,slot,x);
    const math=hitMacInline(target,x,y);
    if(math)return formulaHit(b,math,x);
    if(target.closest('math'))return;
    const hit=document.caretPositionFromPoint?.(x,y)??document.caretRangeFromPoint?.(x,y);
    if(!hit)return;
    const node=hit.offsetNode??hit.startContainer,local=hit.offset??hit.startOffset;
    const at=sourceOffset(b,node,local);
    if(at!=null)return {node,local,at};
  }
  function editingHit(event){
    const f=active?.field;
    if(!enabled||!f||active.inlineEquation||f.value!==state.text.slice(active.start,active.end)||
       event.target!==f&&(!event.target.closest('.inline-sheet')||
         event.target.closest('input,button,.mac-picture-source,.inline-mark')))return;
    const link=event.target.closest('a');
    if(link)return linkHit(active.block,link,event.clientX,event.clientY)?.at;
    const slot=event.target.closest('img,.image-missing');
    if(slot)return pictureHit(active.block,slot,event.clientX)?.at;
    const math=hitMacInline(event.target,event.clientX,event.clientY);
    if(math)return formulaHit(active.block,math,event.clientX)?.at;
    if(event.target.closest('math'))return;
    const at=fieldDropOffset(f,event);
    if(!Number.isInteger(at)||at<0||at>f.value.length)return;
    return active.start+(graphemeAt(f.value,at)?.[0]??at);
  }
  // Plain paragraphs use the native textarea. Its selection stops at
  // the field edge. Extend only the visual highlight during the gesture
  // and verify the actual source range once the pointer is released.
  if(enabled){
    const key='mac-prose-drag',paint=typeof Highlight==='function'&&globalThis.CSS?.highlights;
    let drag;
    function stop(){
      if(!drag)return;
      if(paint)paint.delete(key);
      drag=null;
    }
    paper.addEventListener('pointerdown',event=>{
      stop();
      const f=active?.field;
      if(event.button||event.shiftKey||event.ctrlKey||event.metaKey||event.altKey||
         event.defaultPrevented||!['mouse','pen'].includes(event.pointerType)||state.large||state.raw||
         state.readOnly||composing||switching||pageBusy||active?.inlineEquation)return;
      // Browsers start a native selection on an arbitrary MathML leaf.
      // Keep the verified side of the equation from the actual press.
      // A stationary click still opens the TeX body via pickMacInline.
      const {clientX:x,clientY:y}=event;
      const link=event.target.closest('a');
      const picture=event.target.closest('img,.image-missing');
      const atom=link||picture||state.inline&&hitMacInline(event.target,x,y);
      if(atom&&!atom.closest('.editing,button')){
        const block=blocks.find(b=>b.node?.contains(atom));
        const resolve=link?linkHit:picture?pictureHit:formulaHit;
        const edge=section(block)&&resolve(block,atom,x,y);
        if(edge)drag={id:event.pointerId,source:state.text,block,atom,resolve,x,y,anchor:edge.at};
        return;
      }
      if(!f||event.target!==f||active.block.kind!=='paragraph'||
         active.node.matches('.local-format,.live')||!section(active.block))return;
      drag={id:event.pointerId,f,source:state.text};
    },true);
    function hit(event){
      const {f,source}=drag;
      if(f!==active?.field||f!==document.activeElement||source!==state.text||
         f.value!==source.slice(active.start,active.end))return;
      // The first move is after native mousedown but before the field
      // extends its range. WebKit reports direction "none" even backwards.
      if(drag.anchor==null){
        if(f.selectionStart!==f.selectionEnd)return;
        drag.anchor=active.start+f.selectionStart;
      }
      return readerHit(event);
    }
    document.addEventListener('pointermove',event=>{
      if(!drag||event.pointerId!==drag.id)return;
      if(!(event.buttons&1))return stop();
      if(drag.atom)return;
      const edge=hit(event);
      if(!paint)return;
      if(!edge||Math.abs(drag.anchor-edge.at)>8192){paint.delete(key);return}
      const range=document.createRange();
      if(edge.at<drag.anchor){
        range.setStart(edge.node,edge.local);range.setEndBefore(active.node);
      }else{
        range.setStartAfter(active.node);range.setEnd(edge.node,edge.local);
      }
      paint.set(key,new Highlight(range));
    },true);
    document.addEventListener('pointerup',event=>{
      if(!drag||event.pointerId!==drag.id)return;
      if(drag.atom){
        const {source,block,atom,resolve,x,y,anchor}=drag;
        stop();
        if(source!==state.text||!atom.isConnected||!blocks.includes(block)||
           Math.hypot(event.clientX-x,event.clientY-y)<4||resolve(block,atom,x,y)?.at!==anchor)return;
        const target=document.elementFromPoint(event.clientX,event.clientY);
        if(!target||!paper.contains(target)||atom.contains(target)||hitMacInline(target,event.clientX,event.clientY)===atom)return;
        const at=active?.node.contains(target)?
          editingHit({target,clientX:event.clientX,clientY:event.clientY}):readerHit(event)?.at;
        take(event,anchor,at);
        return;
      }
      const edge=hit(event),anchor=drag.anchor;
      stop();
      if(edge)take(event,anchor,edge.at);
    },true);
    for(const name of ['pointercancel','dragstart','compositionstart','input','keydown'])
      document.addEventListener(name,stop,true);
    window.addEventListener('blur',stop);
    hooks.start.push(()=>resetHooks.push(stop));
  }
  if(enabled)paper.addEventListener('pointerdown',event=>{
    const f=active?.field;
    if(!event.shiftKey||event.button||event.ctrlKey||event.metaKey||event.altKey||!f||
       f!==document.activeElement||active.node.contains(event.target)||
       f.value!==state.text.slice(active.start,active.end))return;
    const hit=readerHit(event);
    if(!hit)return;
    const anchor=active.start+(f.selectionDirection==='backward'?f.selectionEnd:f.selectionStart);
    take(event,anchor,hit.at);
  },true);
  if(enabled)paper.addEventListener('mouseup',event=>{
    if(event.button||event.defaultPrevented||event.shiftKey||event.metaKey||event.altKey||event.ctrlKey||
       state.raw||state.large||state.readOnly||composing||switching||pageBusy)return;
    const s=getSelection();
    if(s.isCollapsed||s.rangeCount!==1)return;
    const from=s.anchorNode,to=s.focusNode;
    const prose=node=>node?.nodeType===3&&paper.contains(node)&&
      !node.parentElement.closest('.editing,textarea,button,math,.image-missing,.footnote-ref,.doc-toc');
    if(!prose(from))return;
    if(from.parentElement.closest('a'))return;
    const a=blocks.find(it=>it.node?.contains(from));
    const f=active?.field;
    const link=event.target.closest('a');
    if(link){
      const target=blocks.find(it=>it.node?.contains(link));
      if(!section(a)||!section(target))return;
      const hit=linkHit(target,link,event.clientX,event.clientY);
      return take(event,sourceOffset(a,from,s.anchorOffset),hit?.at);
    }
    // A native selection may report the last text node before MathML
    // even when the pointer was released inside the denominator.
    const picture=event.target.closest('img,.image-missing');
    const math=hitMacInline(event.target,event.clientX,event.clientY);
    if(picture||math){
      const target=blocks.find(it=>it.node?.contains(picture??math));
      if(!section(a)||!section(target))return;
      const hit=picture?pictureHit(target,picture,event.clientX):formulaHit(target,math,event.clientX);
      return take(event,sourceOffset(a,from,s.anchorOffset),hit?.at);
    }
    if(f&&active.node.contains(to)&&active.node.contains(event.target)){
      // A native drag into the editor ends on its projected text or
      // on the textarea's container. The old insertion point is neither.
      if(!section(a)||!section(active.block))return;
      return take(event,sourceOffset(a,from,s.anchorOffset),editingHit(event));
    }
    if(!prose(to))return;
    const b=blocks.find(it=>it.node?.contains(to));
    // The single-block path can verify literal text. Across paragraphs,
    // the native selection contains generated breaks and task controls.
    // Map both actual text nodes independently in their own reader blocks.
    if(a===b||!b?.node.contains(event.target)||!section(a)||!section(b))return;
    take(event,sourceOffset(a,from,s.anchorOffset),sourceOffset(b,to,s.focusOffset));
  },true);
  // A replacement across the boundary into a quote adopts its first
  // surviving paragraph, just like Delete from the preceding line. Never
  // infer the selected endpoint from repeated characters in a text diff.
  function joinedQuote(range,start,end,value,caret){
    if(!range||start>=end||start<0||end>range.source.length||caret<start)return;
    const {parts,source}=range,first=parts[0],last=parts.at(-1);
    if(!/^(p|h[1-6])$/.test(first.tag)||last.tag!=='blockquote'||!first.rows.some(r=>r.body<=start&&start<=r.end)||
       value===source||!value.startsWith(source.slice(0,start))||value.slice(caret)!==source.slice(end))return;
    const row=last.rows.find(r=>r.body<=end&&end<=r.end);
    if(!row||row.depth!==1||row.list||row.heading||row.end===source.length)return;
    const plain=call({op:'macQuoteTakeFirst',text:source.slice(row.start)});
    if(plain==null||!plain.startsWith(source.slice(row.body,end)))return;
    const tail=plain.slice(end-row.body);
    if(tail!==source.slice(end))return value.slice(0,caret)+tail;
  }
  // While a candidate is pending, retain the old source coordinates
  // (minus just the selected span) for bold, links and math. Hide the
  // continuation markers now, and change the file only on commit.
  function markedQuote(range,start,end,text){
    const first=range.parts[0],last=range.parts.at(-1);
    if(last.tag!=='blockquote'||last.rows.some(r=>r.depth!==1||r.heading||r.list)||
       joinedQuote(range,start,end,text,start)==null)return;
    const index=last.rows.findIndex(r=>r.body<=end&&end<=r.end);
    const delta=end-start;
    const lead={...first.rows[0],end:last.rows[index].end-delta};
    const parts=[{...first,rows:[lead]}];
    const tail=last.rows.slice(index+1).map(r=>({
      ...r,start:r.start-delta,body:r.body-delta,end:r.end-delta
    }));
    const gap=tail.findIndex(r=>r.body===r.end);
    const lines=tail.slice(0,gap<0?tail.length:gap);
    if(lines.length){
      if(first.tag!=='p')parts.push({tag:'p',rows:[]});
      const rows=parts.at(-1).rows;
      for(const line of lines)rows.push({...line,softBreak:!!rows.length});
    }
    if(gap>=0&&gap+1<tail.length)parts.push({...last,rows:tail.slice(gap+1)});
    return {rows:parts.flatMap(p=>p.rows),parts};
  }
  function marked(range,start,end,text){
    return markedList(range,start,end)??markedQuote(range,start,end,text);
  }
  // Return a collapsed range to its original block. An edit that retains
  // a selection (such as clicking a task) needs new descriptors instead.
  function restore(field){
    if(!active?.block?.macRange||active.field!==field||field!==document.activeElement||composing||
       pageBusy||switching||field.value!==state.text.slice(active.start,active.end))return false;
    const a=active.start+field.selectionStart,b=active.start+field.selectionEnd;
    if(a!==b&&active.block.macRange.source===field.value)return false;
    const direction=field.selectionDirection;
    draw(a,b,{still:true,keepRange:a!==b,direction});
    if(a!==b)editCommands.orient(direction);
    else showCaret();
    return true;
  }
  function select(event,anchor,focus){
    event.preventDefault();
    const left=Math.min(anchor,focus),right=Math.max(anchor,focus);
    const direction=focus<anchor?'backward':'forward';
    if(!active||left<active.start||right>active.end)draw(left,right,{keepRange:true,direction,still:true});
    const f=active?.field;
    if(!f||left<active.start||right>active.end)return true;
    f.setSelectionRange(left-active.start,right-active.start,direction);
    if(restore(f))return true;
    markCaret();styleField();
    const highlights=active.node.querySelectorAll('.mac-text-selection');
    const target=direction==='backward'?highlights[0]:highlights[highlights.length-1];
    if(target)target.scrollIntoView({block:'nearest'});
    else if(left===right)showCaret();
    return true;
  }
  const list=plan=>plan?.tag==='ol'||plan?.tag==='ul';
  function extend(event,info,left){
    if(!info||active.inlineEquation||!event.cancelable)return false;
    const {f,plan}=info;
    if(plan.draft||plan.waiting||f.value!==state.text.slice(active.start,active.end))return false;
    const back=f.selectionDirection==='backward';
    const anchor=active.start+(back?f.selectionEnd:f.selectionStart);
    const at=back?f.selectionStart:f.selectionEnd;
    const atom=localInline.glyphStep(f,at,left);
    if(atom!=null)return select(event,anchor,active.start+atom);
    const pos=breakPosition(active.block,plan,at,left);
    if(pos===active.start+at){event.preventDefault();return true}
    return pos!=null&&select(event,anchor,pos);
  }
  // A selection from a drag or a restored disk edit lives in page
  // coordinates. Use the same visible stops as the active textarea when
  // the moving edge belongs to an independently parsed, mounted block.
  function streamBreak(pos,left){
    if(!enabled||state.raw||state.readOnly)return;
    const block=blocks.find(b=>b.start<=pos&&pos<=b.end);
    if(!supports(block)||block.end-block.start>8192)return;
    const text=state.text.slice(block.start,block.end),at=pos-block.start;
    const plan=layout(block,text);
    if(!plan||plan.note||plan.draft||plan.waiting||plan.alert||plan.suffix)return;
    // A disk selection uses the reader's mapping. Never consume a dollar
    // pair, alias or escape by spelling alone: it may be inside code.
    if(block.node?.isConnected&&(left?at>0:at<text.length)&&!/[A-Za-z0-9\s]/.test(text.charAt(left?at-1:at))){
      const projection=emojiProjection(text,block);
      const glyph=projection?.step?.(at,left);
      if(glyph!=null)return block.start+glyph;
      if(block.node.querySelector('img[data-path],.image-missing')){
        const images=verifiedMacPictures(block,text);
        if(!images)return pos;
        const hit=images.find(({run})=>(left?run.end:run.start)===at);
        if(hit)return block.start+(left?hit.run.start:hit.run.end);
      }
      if(state.inline&&block.node.querySelector('math')){
        const rows=inlineFormulaSpans(block,text,projection);
        const source=i=>projection?.source(i)??i;
        const eq=rows?.find(r=>source(left?r.to:r.from)===at);
        if(eq)return block.start+source(left?eq.from:eq.to);
      }
    }
    return breakPosition(block,plan,at,left);
  }
  function breakPosition(block,plan,at,left){
    const items=list(plan);
    const rows=macBlocks.visible(plan),i=rows.findIndex(r=>(left?r.body:r.end)===at);
    if(i<0)return;
    // There is no previous break before the first line of the file.
    // A native Shift-Left would select just the space in a hidden marker.
    // Offset zero in a later disk window is not the start of the file.
    if(left&&!i&&!block.start&&!rows[i].start&&at>0&&
       (!state.large||flow.store.pieces[0].page===0))return at;
    const step=left?-1:1;
    let next=rows[i+step],base=block.start;
    if(plan.parts&&next)return base+(left?next.end:next.body);
    if(!next&&!block.listPart&&!block.quotePart)return outside(block,left);
    const valid=row=>items?row?.level!=null:row?.depth!=null&&!row.draft;
    if(!valid(rows[i]))return;
    if(!next){
      const part=items?block.listPart:block.quotePart;
      if(!(left?(items?part?.previous:part?.before):part?.after))return;
      const b=state.large||state.dense?flow.adjacent(block,left):blocks[blocks.indexOf(block)+step];
      if(!(items?b?.listPart:b?.quotePart))return;
      const other=macBlocks.describe(state.text.slice(b.start,b.end),b);
      if(other?.tag!==plan.tag)return;
      base=b.start;next=macBlocks.visible(other).at(left?-1:0);
    }
    if(!valid(next))return;
    const pos=base+(left?next.end:next.body),here=block.start+at;
    // Both endpoints belong to parsed visible rows. Their prefixes can
    // contain tasks, nested quotes or a heading. Check only the separator
    // before the destination row. Never swallow an unparsed physical line.
    const from=Math.min(pos,here),to=left?block.start+rows[i].start:base+next.start;
    const gap=state.text.slice(from,to);
    if(items?!/^\n{1,2}$/.test(gap)&&!(left?rows[i]:next).compact:
       !/^\n(?:(?:> )*> ?\n)*$/.test(gap))return;
    return pos;
  }
  const supports=block=>enabled&&['quote','list','paragraph','heading'].includes(block?.kind);
  function continues(block,other,up){
    if(block.quotePart)return !!(other?.quotePart&&(up?block.quotePart.before:block.quotePart.after));
    if(block.listPart)return !!(other?.listPart&&(up?block.listPart.previous:block.listPart.after));
    return !!(other&&(up?adjacent(other,block):adjacent(block,other))&&section(block)&&section(other));
  }
  // When only the moving end is mounted, keep the remote anchor in file
  // coordinates. Measure just this visible reader row. All positions in
  // runs are display offsets until the result is mapped back to source.
  function readerRow(block,text,row){
    const projection=emojiProjection(text,block);
    const raw=i=>projection?.source(i)??i,display=i=>projection?.display(i)??i;
    const runs=[];
    for(const run of sourceRuns(block,text,projection,true)){
      if(runs.length===512)return;
      if(raw(run.to)<=row.body||raw(run.from)>=row.end)continue;
      if(run.node.nodeType!==3){runs.push(run);continue}
      const start=Math.max(run.skip??0,display(row.body)-run.from);
      const end=Math.min(run.node.length,display(row.end)-run.from);
      if(start<end)runs.push({...run,start,end});
    }
    if(runs.length)return {runs,raw,display};
  }
  function readerEdge(item){
    const pos=item.store.local(item.focus);
    if(pos==null)return;
    const block=blocks.find(b=>b.start<=pos&&pos<=b.end);
    if(!block?.node?.isConnected||!supports(block))return;
    const plan=section(block),offset=pos-block.start;
    const row=plan&&macBlocks.visible(plan).find(r=>r.body<=offset&&offset<=r.end);
    if(!row)return;
    const text=state.text.slice(block.start,block.end);
    if(/[\u0590-\u08ff\u202a-\u202e\u2066-\u2069]/.test(text)||getComputedStyle(block.node).direction!=='ltr')return;
    const line=readerRow(block,text,row);
    if(!line)return;
    const {runs,raw,display}=line,at=display(offset);
    if(raw(at)!==offset)return;
    const range=document.createRange();
    let box;
    for(const {node,from,to,start,end} of runs){
      if(node.nodeType===3){
        const i=at-from;
        if(i<start||i>end)continue;
        range.setStart(node,i);range.collapse(true);
        box=Array.from(range.getClientRects()).at(-1);
      }else if(at===from||at===to){
        const r=node.getBoundingClientRect();
        box={top:r.top,height:r.height,left:at===from?r.left:r.right};
      }else if(from<at&&at<to)return;
      if(box?.height)break;
    }
    // Hidden opening and closing emphasis markers share the visible
    // boundary of the first or last painted glyph.
    if(!box&&(offset===row.body||offset===row.end)){
      const first=offset===row.body,{node,start,end}=runs.at(first?0:-1);
      if(node.nodeType===3){
        range.setStart(node,first?start:end);range.collapse(true);
        box=Array.from(range.getClientRects()).at(-1);
      }
    }
    if(!box?.height)return;
    function* walk(left){
      for(const run of left?runs.slice().reverse():runs){
        if(run.node.nodeType!==3){
          if(left?run.to<=at:run.from>=at)yield run;
          continue;
        }
        const i=at-run.from;
        const start=left?run.start:Math.max(i,run.start),end=left?Math.min(i,run.end):run.end;
        if(start<end)yield {...run,start,end};
      }
      return display(left?row.body:row.end);
    }
    return {item,block,plan,row,text,box,at,raw,walk};
  }
  // A disk drag normally lives on a separate clipboard field. For a
  // painted-line command, promote only a fully verified, mounted range.
  // A long range stays in the reader. Do not create a giant textarea.
  function streamMove(event,move,remote){
    const item=streamSelection.current;
    if(!enabled||!state.large||state.raw||state.readOnly||active||!event.cancelable||
       event.defaultPrevented||event.target.id!=='stream-selection'||!event.shiftKey||
       event.isComposing||event.keyCode===229||composing||switching||pageBusy||
       !item?.data?.text||item.preview||item.store!==flow.store||streamInput.pending)return false;
    streamSelection.mountFocus(item);
    const {start,end,direction}=item.span;
    const a=item.store.local(start),b=item.store.local(end);
    const local=a!=null&&b!=null&&b-a<=8192;
    if(local&&(a>=b||state.text.slice(a,b)!==item.data.text))return false;
    const path=local?blocks.filter(it=>it.end>=a&&it.start<=b):[];
    if(!local||path.length>64||!path.length||path[0].start>a||path.at(-1).end<b){
      const edge=remote&&readerEdge(item);
      if(!edge)return false;
      const pos=remote(edge);
      if(pos==null)return false;
      event.preventDefault();
      if(streamSelection.moveFocus(item,pos))flow.revealSelection(Math.max(0,pos-(pos===edge.block.end?1:0)));
      return true;
    }
    if(!selectable(path,a,b))return false;
    let moved=false;
    streamSelection.clear();
    try{
      draw(a,b,{still:true,keepRange:true,direction});
      const f=active?.field;
      if(f&&document.activeElement===f&&active.start+f.selectionStart===a&&
         active.start+f.selectionEnd===b&&f.value.slice(f.selectionStart,f.selectionEnd)===item.data.text){
        editCommands.orient(direction);
        moved=move(f);
      }
    }finally{
      if(!moved)streamSelection.select(item.anchor,item.focus,undefined,undefined,item.data);
    }
    event.preventDefault();
    return true;
  }
  // Reuse the ordinary vertical arrow's measured column, including soft
  // wraps. Temporarily project the moving endpoint as a caret. No native
  // input or history record is created during this synchronous measurement.
  function vertical(event,move){
    const {block,field:f,start}=active;
    if(!supports(block)||!event.cancelable||active.inlineEquation||streamSelection.current||
       f.value!==state.text.slice(start,active.end))return false;
    const plan=layout(block,f.value);
    if(!plan||plan.note||plan.draft||plan.waiting||plan.alert||plan.rows.some(r=>r.draft))return false;
    return endpoint(plan,move);
  }
  // Command+Shift selects the painted line, not the raw textarea line.
  // Search only text runs touching the caret. A built-up equation or a
  // single displayed emoji must be selected at its complete source edges.
  function line(event,info,left){
    if(!info)return streamMove(event,f=>{
      const plan=layout(active.block,f.value);
      return !!plan&&line(event,{f,plan},left);
    },({block,at,box,raw,walk})=>block.start+raw(linePosition(at,box,left,walk(left))));
    if(!event.cancelable||active.inlineEquation||info.plan.draft)return false;
    return endpoint(info.plan,(anchor,at,row)=>{
      const box=projectedCaretBox(active.field);
      if(!box?.height||row.draft)return false;
      const sheet=active.node.querySelector('.inline-sheet');
      if(!sheet?.querySelector('.inline-caret'))return false;
      const limit=left?row.body:row.end;
      const pos=linePosition(at,box,left,localInline.arrowRuns(sheet,left,limit));
      return select(event,anchor,active.start+pos);
    });
  }
  function linePosition(at,box,left,runs){
    const center=box.top+box.height/2;
    const here=r=>r.height&&r.top<=center&&r.bottom>=center;
    const range=document.createRange();
    let pos=at;
    while(true){
      const {value,done}=runs.next();
      // At the real edge include hidden delimiters and link targets.
      // At a soft wrap stop at the last glyph we measured.
      if(done){pos=value??pos;break}
      const {node,from,to,start,end}=value;
      if(node.nodeType!==3){
        if(!here(node.getBoundingClientRect()))break;
        pos=left?from:to;
        continue;
      }
      // If a text node wraps, find the first or last glyph on this
      // line. An empty range at a wrap can report both lines.
      const extent=end-start;
      let lo=0,hi=extent;
      while(lo<hi){
        const n=Math.ceil((lo+hi)/2);
        const i=left?end-n:start+n-1;
        range.setStart(node,i);range.setEnd(node,i+1);
        if(here(range.getBoundingClientRect()))lo=n;
        else hi=n-1;
      }
      if(!lo)break;
      pos=from+(left?end-lo:start+lo);
      if(lo<extent){
        const span=graphemeAt(node.data,left?end-lo:start+lo-1);
        if(span)pos=from+span[left?0:1];
        break;
      }
    }
    return pos;
  }
  function endpoint(plan,move){
    const {field:f,start}=active;
    const a=f.selectionStart,b=f.selectionEnd,direction=f.selectionDirection;
    const back=direction==='backward',at=back?a:b;
    const row=macBlocks.visible(plan).find(r=>r.body<=at&&at<=r.end);
    if(!row)return false;
    if(a===b)return move(start+at,at,row);
    let moved=false;
    try{
      f.setSelectionRange(at,at);styleField();
      moved=move(start+(back?b:a),at,row);
      return moved;
    }finally{
      if(!moved&&active?.field===f){
        f.setSelectionRange(a,b,direction);markCaret();styleField();
      }
    }
  }
  return {layout,combine,marked,joinedQuote,restore,formulaHit,pictureHit,linkHit,readerHit,editingHit,take,extend,streamBreak,readerRow,streamMove,select,vertical,supports,continues,line};
})();
