// Continuous viewport. Byte windows are an I/O concern only. A mounted section
// can straddle a disk boundary; the active section owns its IME session.
const flow=(()=>{
  let store,index,runs=[],layout,observer,serial=0,loading=null,frame=0,meta=null;
  let initialPlan=null,visits,lastRead;
  let average=0,current=0,position=0,failure=null,waiting=false;
  const height=()=>scrollPane.clientHeight;
  const head=()=>store.pieces[0].page;
  const tail=()=>store.pieces.at(-1).page;
  const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
  const runFor=pos=>runs.find(r=>pos<r.end)??runs.at(-1);
  const blockAt=pos=>blocks.find(b=>b.start<=pos&&b.end>=pos);
  const wrappedText=b=>!!b.listPart||!!b.quotePart||['paragraph','source','context-pending'].includes(b.kind)||
    b.kind==='code'&&b.node?.classList.contains('mac-code-part');
  // A wheel scroll can replace the entire disk window. Keep just the
  // focused section connected so even a keyless IME commit still has its
  // original native target. Nothing from this window belongs to blocks
  // or active while the user reads a different part of the file.
  let parked;
  function releaseField(){
    const old=parked;
    parked=null;
    old?.run.node.remove();
  }
  // History invalidates the field and its projected selection. The file
  // entries themselves are immutable until the document generation changes.
  function replayWindow(){
    if(parked&&parked.field===document.activeElement)
      return {store,entries:parked.pieces.map(p=>p.entry)};
  }
  function parkedSource(){
    if(!parked||parked.store!==store||state.raw!==parked.raw||active)return;
    const {owner,field,pieces,cell}=parked;
    if(field!==document.activeElement||pieces.some(p=>p.raw!==(pageEdits.get(p.page)?.text??p.entry.text)))return;
    if(cell){
      if(field.value!==cell.value)return;
      const selection=[field.selectionStart,field.selectionEnd,field.selectionDirection];
      return {owner,point:cell.point,cell:{...cell,selection}};
    }
    const at=owner.start+field.selectionStart;
    const piece=pieces.find(p=>at<p.end)??pieces.at(-1);
    return {owner,point:{page:piece.page,offset:at-piece.start},text:pieces.map(p=>p.plain).join('')};
  }
  // Save and restore the reading position separately from the edit range.
  // The latter is always remapped by the native writer. This bookmark is
  // only used for scrolling, never for inserting or removing text.
  function readingBookmark(snapshot){
    if(scrollPane.scrollTop<=0)return {edge:'first'};
    if(scrollPane.scrollTop+height()>=scrollPane.scrollHeight-2)return {edge:'last'};
    return streamReading.bookmark(store,readingPosition(),snapshot);
  }
  function restoreReading(mark,positions){
    const owner=active,field=focusedField();
    if(!field||!state.large||composing||pageBusy)return;
    const {selectionStart,selectionEnd,selectionDirection}=field;
    const target=streamReading.target(mark,positions,store.total);
    const [first,count]=range(target.page);
    // Settling a provisional heading can shift the whole layout while
    // pinning the same field to the same screen row. Cancel for a new
    // scroll, not for that internal height compensation.
    const top=scrollPane.scrollTop,fieldY=field.getBoundingClientRect().top;
    return move(first,count,records=>{
      if(field!==document.activeElement||owner!==active||field.selectionStart!==selectionStart||
         field.selectionEnd!==selectionEnd||field.selectionDirection!==selectionDirection)return;
      if(Math.abs(scrollPane.scrollTop-top)>2&&Math.abs(field.getBoundingClientRect().top-fieldY)>2)return;
      const keep=target.locate(records,pageEdits);
      if(!keep)return;
      streamSelection.remember();
      parkField();
      if(!parked)return;
      state.text=store.bind(records);meta=null;state.caret=keep.pos;
      plan(null,null,{},keep);
      if(mark.edge){
        scrollPane.scrollTop=mark.edge==='last'?layout.extent:0;
        paint();
      }
    },'locate');
  }
  function focusedField(){
    const field=document.activeElement;
    if(active?.field===field||macGridHistory.owns(field))return field;
  }
  function parkField(){
    if(!desktop||window.__rillMac!==true||!state.large||!active||switching||state.readOnly||
       streamSelection.current||streamGridSelection.current||parked)return;
    const field=focusedField();
    if(!field||field.readOnly||field.disabled)return;
    // A grid owns a decoded cell, but only its complete source can safely
    // be reattached. Keep the original controls and physical row together.
    const cell=active.field?null:streamGridPath.capture(true);
    const source=state.text.slice(active.start,active.end);
    if(cell?field.value!==cell.value:!active.field||field.value!==source)return;
    const run=runs.find(r=>r.node===active.node.parentElement);
    if(!run||!run.items.includes(active.block))return;
    // At this point scrollTop is already the destination. Reconstruct
    // where the row was in the last frame before the distant seek.
    const track=active.paintedTrack;
    if(track){
      const pin=active.fragmentCell?field.closest('tr'):active.node;
      const rect=pin.getBoundingClientRect();
      track.dy=rect.top-scrollPane.getBoundingClientRect().top+scrollPane.scrollTop-track.top;
      track.size=rect.height;
    }
    parked={owner:active,field,cell,source,caret:state.caret,run,runs,store,
      pieces:store.pieces,meta,waiting,raw:state.raw,start:store.point(active.start)};
    if(active.field&&(active.block.listPart||active.block.quotePart)){
      const glyph=localInline.focusGlyph(active);
      if(glyph)parked.glyph={...glyph,point:store.point(active.start+glyph.at),ranges:new WeakMap()};
    }
    for(const r of runs){
      if(r!==run){r.node=r.items=null;continue}
      for(const b of r.items)if(b!==active.block){b.node.remove();b.node=null}
    }
    run.node.classList.add('parked-field');
  }
  function clearProjection(){
    if(!parked)return paper.replaceChildren();
    for(const node of [...paper.children])if(node!==parked.run.node)node.remove();
  }
  // Coming back by scrolling should uncover the original selection before
  // the next key, without recentering the paragraph or transferring focus.
  function revealParked(){
    if(!parked||active||loading||switching||waiting||streamSelection.current)return;
    const {owner,cell}=parked;
    // A read window may split the same table at another line. Wait for
    // the actual cell row, even when the surrounding fragment changed.
    if(cell&&cell.wholeRow==null){
      const pos=store.local(cell.point);
      if(pos==null)return;
      const b=blocks.find(b=>b.gridPart&&b.start<=pos&&pos<b.end);
      if(!b?.node?.isConnected||b.gridPart.header!==owner.block.gridPart.header)return;
      const rect=streamTable.rowBox(b,pos,cell.source);
      if(!rect?.height)return;
      const view=scrollPane.getBoundingClientRect();
      if(rect.bottom<=view.top||rect.top>=view.bottom)return;
      return resumeField(rect.top-view.top);
    }
    const start=store.local(parked.start);
    const b=start==null?null:blocks.find(b=>b.start===start&&b.end-start===owner.end-owner.start);
    if(!b&&parked.glyph)return revealFragment(parked.glyph);
    if(!b?.node?.isConnected)return;
    const rect=b.node.getBoundingClientRect(),view=scrollPane.getBoundingClientRect();
    if(rect.bottom<=view.top||rect.top>=view.bottom||state.text.slice(b.start,b.end)!==parked.source)return;
    return resumeField(rect.top-view.top);
  }
  // A list or quotation can be split at a different line on the way
  // back. Align the same source glyph in the reader and the live editor.
  function revealFragment(mark){
    const pos=store.local(mark.point);
    if(pos==null||!parked.owner.node.contains(mark.range.startContainer))return;
    const b=blocks.find(b=>b.kind===parked.owner.block.kind&&b.start<=pos&&pos+mark.size<=b.end);
    if(!b?.node?.isConnected)return;
    const view=scrollPane.getBoundingClientRect(),box=b.node.getBoundingClientRect();
    if(box.bottom<=view.top||box.top>=view.bottom)return;
    if(!mark.ranges.has(b.node))mark.ranges.set(b.node,streamHighlight.fragment(b,pos,pos+mark.size));
    const rect=mark.ranges.get(b.node)?.getBoundingClientRect();
    if(!rect?.height||rect.bottom<=view.top||rect.top>=view.bottom)return;
    return resumeField(rect.top-view.top,mark.range);
  }
  function scrollTrack(){
    const h=height();
    return {top:scrollPane.scrollTop,span:scrollPane.scrollHeight-h,
      width:scrollPane.clientWidth,height:h,raw:state.raw};
  }
  // Return to an editor before falling back to any cached reading frame.
  function seekParked(){
    const track=parked.owner.paintedTrack;
    if(!track||track.dy>=track.height||track.dy+track.size<=0||
       streamSelection.current||streamGridSelection.current)return;
    const delta=streamReading.delta(track,scrollTrack());
    if(delta==null)return;
    const dy=track.dy-delta;
    if(dy>=track.height||dy+track.size<=0)return;
    return resumeField(dy);
  }
  function revisit(){
    if(!visits||streamSelection.current||streamGridSelection.current||visibleField())return;
    const pick=visits.find(scrollTrack());
    if(pick&&(!pick.mark.first||state.raw||index.get(pick.mark.first)))return pick;
  }
  function resumeField(row,glyph){
    if(!parked)return true;
    const {owner,field,cell,caret,run,pieces}=parked;
    if(active||store!==parked.store||state.raw!==parked.raw||state.readOnly||switching||pageBusy||
       field!==document.activeElement||field.readOnly||streamSelection.current||
       pieces.some(p=>p.raw!==(pageEdits.get(p.page)?.text??p.entry.text)))return false;
    // A late reply to the abandoned scroll must not take the field back.
    serial++;loading=failure=null;
    observer.disconnect();
    clearProjection();
    state.text=store.bind(pieces.map(p=>p.entry));
    runs=parked.runs;meta=parked.meta;waiting=parked.waiting;
    parked=null;active=owner;
    paper.toggleAttribute('data-context-pending',waiting);
    run.node.classList.remove('parked-field');
    blocks=run.items;
    if(cell)state.caret=caret;
    else markCaret();
    reflow();
    mount(run,null,owner);
    measure();
    const pin=glyph??(row!=null&&owner.fragmentCell?field.closest('tr'):owner.node);
    if(row==null)anchor(state.caret,height()*.35);
    else{
      const offset=pin===owner.node?0:pin.getBoundingClientRect().top-owner.node.getBoundingClientRect().top;
      anchor(owner.start,row-offset);
    }
    paint();
    if(row!=null)scrollPane.scrollTop+=Math.round(pin.getBoundingClientRect().top-scrollPane.getBoundingClientRect().top-row);
    else if(cell)field.scrollIntoView({block:'nearest',inline:'nearest'});
    else showCaret();
    refreshContext();
    schedule();
    return true;
  }
  function resumeInput(event){
    if(!parked||event.target!==parked.field||event.defaultPrevented)return;
    if(event.type==='keydown'&&(
      ['Shift','Meta','Control','Alt','CapsLock','PageDown','PageUp'].includes(event.key)||
      (event.metaKey||event.ctrlKey)&&!event.altKey&&['j','s','o','n','w','f','z'].includes(event.key.toLowerCase())&&
        !(parked.cell&&['j','z'].includes(event.key.toLowerCase()))))return;
    if(!resumeField()){
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }
  function reset(){
    releaseField();
    observer?.disconnect();
    cancelAnimationFrame(frame);frame=0;
    index?.cancel();index=null;
    visits=lastRead=null;
    store=layout=loading=meta=failure=initialPlan=null;serial++;
    runs=[];position=current=0;
    paper.classList.remove('continuous');
    waiting=false;paper.removeAttribute('data-context-pending');
    paper.style.height='';paper.inert=false;
  }
  function cursor(end=false){
    if(active?.field)return store.point(active.start+(end?active.field.selectionEnd:active.field.selectionStart));
    if(active?.fragmentCell)return store.point(state.caret);
    return store.point(active?.start??visible().pos);
  }
  function visible(){
    if(!layout)return {pos:0,dy:0};
    const y=scrollPane.scrollTop,run=layout.at(y);
    if(run.node){
      const top=scrollPane.getBoundingClientRect().top;
      for(const block of run.items){
        const rect=block.node.getBoundingClientRect();
        if(rect.bottom>top)return {pos:block.start,dy:rect.top-top};
      }
    }
    const fraction=clamp((y-run.y)/run.height,0,1);
    return {pos:run.start+Math.round((run.end-run.start)*fraction),dy:0};
  }
  // Keep the last requested character fixed while a long line is split
  // at a different offset. This is a read-window operation only, outside
  // the per-frame scroll/status path. Once the target leaves the viewport
  // follow the visible text as usual.
  function readingPosition(){
    if(!active&&layout){
      const pos=state.caret;
      const b=blocks.find(b=>b.start<=pos&&pos<b.end);
      if(b?.node?.isConnected&&wrappedText(b)&&(runFor(pos).partial||b.node.offsetHeight>height()/2)){
        const view=scrollPane.getBoundingClientRect(),rect=glyphBox(b,pos);
        if(rect?.height&&rect.top>=view.top&&rect.bottom<=view.bottom)
          return {pos,dy:rect.top-view.top,glyph:true};
      }
    }
    // A code run may begin dozens of rows above the viewport. Loading
    // the preceding page moves its split point, so its top is no longer
    // a stable reference. Pin an actual character on the visible line.
    const anchor=visible();
    if(!state.raw&&desktop&&window.__rillMac===true){
      const grid=blocks.find(b=>b.start===anchor.pos&&b.gridPart&&b!==active?.block);
      if(grid){
        const row=streamTable.readingRow(grid,scrollPane.getBoundingClientRect());
        if(row)return row;
      }
      // Soft lines share one paragraph. The top of that paragraph may be
      // off screen, and its first line can change after a disk read.
      const quote=blocks.find(b=>b.start===anchor.pos&&b.quotePart&&b!==active?.block);
      if(quote){
        const view=scrollPane.getBoundingClientRect(),range=document.createRange();
        const raw=state.text.slice(quote.start,quote.end),projection=emojiProjection(raw,quote);
        for(const {node,from,skip=0} of sourceRuns(quote,raw,projection,true)){
          if(node.nodeType!==3)continue;
          const i=node.data.slice(skip).search(/\S/);
          if(i<0)continue;
          const start=i+skip;
          range.setStart(node,start);
          range.setEnd(node,start+(node.data.codePointAt(start)>65535?2:1));
          const box=range.getBoundingClientRect();
          if(box.top>=view.bottom)break;
          if(!box.height||box.top<view.top||box.bottom>view.bottom)continue;
          const pos=quote.start+(projection?.source(from+start)??from+start);
          return {pos,dy:box.top-view.top,glyph:true};
        }
      }
      // List section boundaries move when a window is rebound. Pin the
      // first visible label, not an invisible marker several rows above it.
      const list=blocks.find(b=>b.start===anchor.pos&&b.listPart&&b!==active?.block);
      if(list){
        const view=scrollPane.getBoundingClientRect();
        for(const li of list.node.querySelectorAll('li')){
          const rect=li.getBoundingClientRect();
          if(rect.top<view.top)continue;
          if(rect.top>=view.bottom)break;
          const walk=document.createTreeWalker(li,NodeFilter.SHOW_TEXT);
          while(walk.nextNode()){
            const node=walk.currentNode,i=node.data.search(/\S/);
            if(i<0||node.parentElement.closest('math,button'))continue;
            const pos=sourceOffset(list,node,i);
            const box=pos!=null&&glyphBox(list,pos);
            if(box?.height&&box.top>=view.top&&box.bottom<=view.bottom)
              return {pos,dy:box.top-view.top,glyph:true};
            break;
          }
        }
      }
      const b=blocks.find(b=>b.start===anchor.pos&&b.kind==='code'&&b.literal);
      const pre=b!==active?.block&&b?.node?.querySelector('pre');
      if(pre?.isConnected){
        const view=scrollPane.getBoundingClientRect(),rect=pre.getBoundingClientRect();
        const y=Math.min(view.bottom,rect.bottom)-Math.max(view.top,rect.top);
        if(y>0){
          const pos=streamLiteral.point({clientX:rect.left+18,
            clientY:Math.max(view.top,rect.top)+y/2},b);
          const box=glyphBox(b,pos);
          if(box?.height&&box.top>=view.top&&box.bottom<=view.bottom)
            return {pos,dy:box.top-view.top,glyph:true};
        }
      }
    }
    return anchor;
  }
  function glyphBox(b,pos){
    if(/[\udc00-\udfff]/.test(state.text[pos]))pos--;
    if(pos<b.start)return;
    const width=state.text.codePointAt(pos)>65535?2:1;
    return streamHighlight.fragment(b,pos,pos+width)?.getBoundingClientRect();
  }
  // A cross-field selection owns an off-paper focus proxy. Only move the
  // viewport if the newly traversed glyph is no longer visible.
  function revealSelection(pos){
    if(!streamSelection.current||active)return;
    const b=blocks.find(b=>b.start<=pos&&pos<b.end);
    const pane=scrollPane.getBoundingClientRect();
    const visible=r=>r?.height&&r.top>=pane.top&&r.bottom<=pane.bottom;
    if(b?.node?.isConnected&&(visible(b.node.getBoundingClientRect())||
       wrappedText(b)&&visible(glyphBox(b,pos))))return;
    const dy=height()*.4;
    anchor(pos,dy,true);paint();
    anchor(pos,dy,true);paint();
  }
  function anchor(pos,dy,glyph=false){
    const r=runFor(pos);
    if(glyph){
      const part=r.items?.find(b=>b.start<=pos&&pos<b.end&&(wrappedText(b)||glyph==='row'&&b.gridPart));
      const rect=part&&part!==active?.block&&
        (part.gridPart?streamTable.rowBox(part,pos):glyphBox(part,pos));
      if(rect?.height){
        // WebKit truncates fractional scroll positions. Repeated small
        // corrections on a long table should round to the nearest pixel.
        const delta=rect.top-scrollPane.getBoundingClientRect().top-dy;
        scrollPane.scrollTop+=glyph==='row'?Math.round(delta):delta;
        return;
      }
    }
    const item=r.items?.find(b=>b.start===pos);
    if(item){scrollPane.scrollTop=r.y+item.node.offsetTop-dy;return}
    // Rebinding at a new byte boundary can split a very long line at a
    // different character. Its first half may be much narrower than its
    // second. Once mounted, anchor the real glyph, not a length fraction.
    const b=r.items?.find(b=>b.start<pos&&pos<b.end);
    if(b&&b!==active?.block&&wrappedText(b)&&b.node.offsetHeight>height()/2){
      const rect=glyphBox(b,pos);
      if(rect?.height){
        scrollPane.scrollTop+=rect.top-scrollPane.getBoundingClientRect().top-dy;
        return;
      }
    }
    scrollPane.scrollTop=r.y+r.height*(pos-r.start)/Math.max(1,r.end-r.start)-dy;
  }
  function reflow(){
    layout=flowLayout(store.total,head(),store.pieces.length,runs,average,height());
    paper.style.height=Math.ceil(layout.extent)+'px';
    for(const r of runs)if(r.node)r.node.style.top=r.y+'px';
  }
  function dimensions(){
    const style=getComputedStyle(paper);
    const scale=parseFloat(style.getPropertyValue('--document-scale'))||1;
    return {columns:Math.max(8,paper.clientWidth/(11*scale)),lineHeight:parseFloat(style.lineHeight)||32};
  }
  // Preserve actual nodes (and the active IME/selection). Mounted heights are
  // measured at the new size, while off-screen estimates use the new columns.
  function remeasure(){
    if(!store||!layout)return;
    const {columns,lineHeight}=dimensions();
    for(const r of runs){
      r.height=r.node?Math.max(1,r.node.offsetHeight):estimateRun(r,columns,lineHeight,state.raw);
    }
    average=clamp(runs.reduce((n,r)=>n+r.height,0)/store.pieces.length,30000,550000);
    reflow();
    schedule();
  }
  // A late formula can grow the last page while an input is focused.
  // Measure in the same layout turn, before the bottom-following resize
  // handler can move the line under the caret. Never follow a hidden field.
  function holdField(cell){
    const field=cell??active?.field;
    if(!store||!layout||!field||field!==document.activeElement||!field.isConnected)return;
    const view=scrollPane.getBoundingClientRect(),box=field.getBoundingClientRect();
    if(box.bottom<=view.top||box.top>=view.bottom)return;
    return ()=>{
      if(field!==document.activeElement||!field.isConnected||
         (cell?!macGridHistory.owns(cell):active?.field!==field))return;
      measure();
      const delta=field.getBoundingClientRect().top-box.top;
      if(Math.abs(delta)>=.5)scrollPane.scrollTop+=delta;
    };
  }
  function measure(shown){
    if(!store||!layout)return;
    const top=scrollPane.scrollTop,a=shown??layout.at(top),y=a.y;
    const bottom=scrollPane.scrollHeight-height()-top<2;
    let changed=false;
    for(const r of runs){
      if(!r.node)continue;
      const h=Math.max(1,r.node.offsetHeight);
      if(r.height!==h){r.height=h;changed=true}
    }
    if(!changed)return;
    reflow();
    if(bottom&&tail()===store.total-1)scrollPane.scrollTop=layout.extent;
    else if(a.y!==y){
      const grid=desktop&&window.__rillMac===true&&a.items?.some(b=>b.gridPart);
      scrollPane.scrollTop=top+(grid?Math.round(a.y-y):a.y-y);
    }
    schedule();
  }
  function parse(r,editing,resolved=null,selection=null){
    const text=state.text.slice(r.start,r.end);
    if(state.raw){
      // A fragment may start after a fence opener. Keep its provenance
      // even though source mode deliberately mounts a plain textarea.
      const rawLiteral=!!(head()&&!meta||r.partial&&['code','math','metadata','html'].includes(r.kind));
      return [{start:r.start,end:r.end,kind:'source',html:'',rawLiteral}];
    }
    if(waiting&&!resolved){
      // A cold seek might land inside a fence that began many pages ago.
      // Retain source offsets but never mount guessed links, tasks or grids.
      // If typing starts first, keep the usual paragraph-sized edit field.
      const fragments=editing&&!r.partial?
        call({op:'render',text,inline:false,syntax:{...syntaxFeatures,fragment:true}}):[];
      if(!fragments.length){
        // A provisional paragraph may be the only mounted part of a
        // recovered document. Its physical line endings stay in the
        // source, outside a replacement of the editable paragraph.
        let end=text.length;
        while(end&&text[end-1]==='\n')end--;
        fragments.push({start:0,end:end||text.length});
      }
      return fragments.map(b=>({start:r.start+b.start,end:r.start+b.end,kind:'context-pending',html:''}));
    }
    const fragment=typeof streamContext==='function'?streamContext(state.text,r,meta,tail()===store.total-1):null;
    if(fragment){
      // Editing a partial fence must not enable whole-fence commands,
      // even if the current fragment happens to form a nested example.
      if(r.kind==='code')fragment.kind='code';
      return [{start:r.start,end:r.end,...fragment}];
    }
    const parsed=typeof renderMathRun==='function'?renderMathRun(r,resolved??runs,store,meta):
      call({op:'render',text,inline:state.inline,tags:equationTags});
    for(const b of parsed){b.start+=r.start;b.end+=r.start}
    return macBlocks.paragraphs(parsed,selection,r.start,r.end,head()===0,tail()===store.total-1,r);
  }
  function inspectBlock(pos){
    if(pos==null)return;
    const run=runs.find(r=>r.start<=pos&&pos<r.end);
    if(!run)return;
    return (run.items??parse(run,false)).find(b=>b.start<=pos&&pos<b.end);
  }
  // While the focused run survives scrolling, the intervening runs can
  // disappear from blocks. Inspect at most the immediate neighbour without
  // mounting a node or changing scroll position, focus or IME ownership.
  function adjacent(block,left){
    const i=runs.findIndex(r=>r.items?.includes(block));
    if(i<0)return;
    const items=runs[i].items,step=left?-1:1;
    const next=items[items.indexOf(block)+step];
    if(next)return next;
    const run=runs[i+step];
    if(run)return (run.items??parse(run,false)).at(left?-1:0);
  }
  // The stream parser records the complete source span before splitting
  // long paragraphs for layout. Its final line terminator is outside the
  // editable body. An open disk window is not proof of a paragraph end.
  function paragraphEnd(block){
    if(block.start===block.end)return block.end;
    const r=runFor(block.start);
    if(!r?.partial)return block.end;
    if(r.kind!=='paragraph'||r.carried||r.blockStart!==block.start||
       state.large&&r.blockEnd===state.text.length&&tail()<store.total-1)return;
    const end=r.blockEnd-(state.text[r.blockEnd-1]==='\n'?1:0);
    if(end>=block.end)return end;
  }
  function mount(r,selection,retained=null){
    const node=r.node=retained?.node.parentElement??document.createElement('div');
    node.className='flow-run';
    if(r.partial&&r.kind==='paragraph'&&r.end<r.blockEnd&&state.text[r.end-1]!=='\n')
      node.classList.add('continued-line');
    node.style.top=r.y+'px';
    const items=r.items??=parse(r,!!selection,null,selection);
    let focus=null;
    if(selection){
      const {pos,end}=selection;
      if(pos===end)macQuotes.openGap(items,pos);
      else{
        macQuotes.combine(items,pos,end);
        macRanges.combine(items,pos,end);
      }
      focus=items.find(b=>pos>=b.start&&pos<=b.end&&end<=b.end);
      focus??=macFinalGrid(items,pos,selection.macEdge);
      if(selection.gridGap&&focus?.kind==='table'&&focus.end===pos)focus=null;
      if(selection.gridGap&&focus?.gridPart){
        // Keep the real row in the reader. A single terminal LF is
        // outside the empty field and must survive the first edit.
        if(focus.end===pos+1&&state.text[pos]==='\n'){
          focus.end=pos;focus.gridPart.rowsEnd--;
        }
        if(focus.end===pos)focus=null;
      }
      if(!focus){
        // A selection spanning several blocks must be editable in one field.
        const touched=items.filter(b=>b.end>pos&&b.start<end);
        // Cmd-End may create an empty field after the parser's last
        // block. It must participate in the same delayed index handoff.
        const pendingEnd=waiting&&desktop&&window.__rillMac===true&&
          pos===end&&pos===state.text.length&&tail()===store.total-1;
        const pendingRange=waiting&&desktop&&window.__rillMac===true&&pos<end&&end-pos<=8192;
        focus={start:Math.min(pos,touched[0]?.start??pos),end:Math.max(end,touched.at(-1)?.end??end),
          kind:pendingEnd||pendingRange?'context-pending':'paragraph',html:'',pendingEnd,pendingRange};
        r.items=items.filter(b=>!touched.includes(b)).concat(focus).sort((a,b)=>a.start-b.start);
      }
    }
    for(const b of r.items){
      if(retained&&b===retained.block)continue;
      const section=b.node=document.createElement('section');
      section.className='block '+b.kind;
      if(b.kind==='code'&&b.literal)section.classList.add('code-fragment');
      if(b!==focus){
        if(state.raw||waiting)section.textContent=state.text.slice(b.start,b.end);
        else renderBlock(section,b);
      }
      section.onclick=e=>{
        if(state.readOnly||pageBusy||composing||switching||e.defaultPrevented||!getSelection().isCollapsed)return;
        const cell=e.target.closest('td,th');
        if(cell&&b.gridPart&&!e.target.closest('input,textarea,button,a')){
          if(!active?.field||active.node!==section)streamTable.open(b,cell,{event:e});
          return;
        }
        if(active?.node===section)return;
        if(b.literal){
          const pos=streamLiteral.point(e,b);
          draw(pos,pos,{left:pos===b.end,codeHit:b.kind==='code'?b:null});
          return;
        }
        if(!cell&&pickMacInline(e,b))return;
        const pos=pointerOffset(e,b);
        if(pos==null)return notify('无法确认原文位置，请在源码模式中编辑');
        draw(pos,pos,cell?gridPointerOptions(e,b,cell):{still:true});
      };
      if(retained&&b.end<=retained.start)node.insertBefore(section,retained.node);
      else node.append(section);
    }
    if(!retained){
      const next=runs.find(o=>o.start>r.start&&o.node);
      paper.insertBefore(node,next?.node??parked?.run.node??null);
    }
    observer.observe(node);
    return focus;
  }
  function paint(){
    const y=scrollPane.scrollTop,h=height();
    const first=runs[0];
    // A long first line can have hundreds of formulas. At rest, render
    // through the bottom plus a few lines. Expand the usual look-ahead
    // gradually on the first scroll, before the user reaches the next run.
    const opening=desktop&&window.__rillMac===true&&state.large&&!state.raw&&!head()&&
      y<h*.6&&first.kind==='paragraph'&&first.partial&&first.lines===1&&
      first.end<first.blockEnd&&first.end<=1536&&state.text[first.end-1]!=='\n';
    const bottom=y+(opening?1.1*h+2*Math.max(0,y):2.3*h);
    let change=false,shown;
    for(const r of runs){
      const visible=r.y<bottom&&r.y+r.height>y-1.3*h;
      // Scrolling back can expose the estimated tail of an unmounted
      // fragment above text already in view. Keep that text fixed when
      // replacing the estimate with the actual height.
      if(!shown&&r.node&&r.y<y+h&&r.y+r.height>y)shown=r;
      if(visible&&!r.node){mount(r);change=true}
      if(!visible&&r.node&&!r.node.contains(active?.node??null)){
        observer.unobserve(r.node);r.node.remove();r.node=r.items=null;change=true;
      }
    }
    if(change){
      measure(shown);
      // Fractions can collapse several source lines into one. A height
      // correction must never leave the bottom of the first frame empty.
      if(opening){
        for(const r of runs){
          if(r.y>=y+h)break;
          if(r.node)continue;
          mount(r);
          measure(shown);
        }
      }
      blocks=runs.flatMap(r=>r.items||[]);
    }
    streamGridSelection.paint(change);
    if(state.dense)return;
    streamSelection.paint();
    const view=visible();
    if(visits){
      lastRead=null;
      if(active)active.paintedTrack=scrollTrack();
      else if(!waiting&&!streamSelection.current&&!streamGridSelection.current&&
              store.pieces.length<=16&&layout.at(scrollPane.scrollTop).node)
        lastRead={...scrollTrack(),first:head(),count:store.pieces.length,pos:view.pos,dy:view.dy};
    }
    const at=store.point(view.pos);
    current=at.page;fileInfo.page=current;
    const piece=store.pieces[current-head()];
    const fraction=(current+at.offset/Math.max(1,piece.plain.length))/store.total;
    position=y<=0?0:y+h>=scrollPane.scrollHeight-2?100:Math.min(99,Math.floor(fraction*100));
    pageStatus();
  }
  function settleContext(){
    // An outline/TOC jump may already have focused a temporary section.
    // Anchor to the requested heading offset, not the beginning of a group
    // of many paragraphs. Do not take focus back after a user moved it.
    const pos=state.caret;
    const focused=blocks.find(b=>b.kind==='context-pending'&&b.node===document.activeElement&&
      b.start<=pos&&pos<b.end);
    const box=focused?.node.getBoundingClientRect(),view=scrollPane.getBoundingClientRect();
    if(!box||box.bottom<=view.top||box.top>=view.bottom){
      plan(null,null,{},readingPosition());
      return;
    }
    plan(null,null,{},{pos,dy:0});
    const target=blocks.find(b=>b.start===pos&&b.kind==='heading')??blockAt(pos);
    if(!target?.node?.isConnected||document.activeElement!==document.body)return;
    target.node.tabIndex=-1;
    target.node.focus({preventScroll:true});
    target.node.scrollIntoView({block:'start'});
  }
  // Resolve a delayed Markdown index without detaching the live textarea.
  // Keep the live field and its source selection. A carried fence, table
  // or equation can have different fragment boundaries from the provisional
  // text. Only project a new slice when it contains BOTH selection ends.
  function settleField(){
    const {field,node,block,start,end}=active;
    if(!field||block?.kind!=='context-pending'||!node.isConnected||
       field.value!==state.text.slice(start,end)||streamSelection.current)return false;
    const from=start+field.selectionStart,to=start+field.selectionEnd,direction=field.selectionDirection;
    // After saving, the prefix index may arrive later than an undo
    // selection. Reconstruct both endpoints using the *current* field.
    // Do not turn a carried fence into a Markdown fragment on the way.
    const range=desktop&&window.__rillMac===true&&from<to&&to-from<=8192;
    const next=range?prepareRuns(from,to,true):prepareRuns();
    const atEnd=active.macEnd&&from===to&&to===end&&end===state.text.length&&
      tail()===store.total-1&&field===document.activeElement;
    const r=next.find(r=>r.start<=start&&r.end>=end)??
      next.find(r=>r.partial&&r.start<=from&&(from<r.end||atEnd)&&to<=r.end);
    if(!r)return false;
    const fragment=r.partial&&['code','table','math'].includes(r.kind);
    // One provisional field can cover several future sections. Recover
    // real prose only within the live inline limit. Lists and quotes
    // additionally need a verified row map around both selection ends.
    const macPart=r.partial&&desktop&&window.__rillMac===true;
    const rows=macPart&&(r.kind==='list'||r.kind==='quote');
    const prose=macPart&&r.kind==='paragraph'&&r.end-r.start<=8192;
    if(r.partial&&!fragment&&!rows&&!prose)return false;
    const items=parse(r,true,next,rows?{pos:from,end:to}:null);
    if(rows&&from<to)macQuotes.combine(items,from,to);
    if(block.pendingRange&&!fragment&&from<to)macRanges.combine(items,from,to);
    // A split table can own the first of two final newlines. The
    // remaining run is only a separator, not editable source text.
    const emptyEnd=atEnd&&!fragment&&!items.length&&start<end&&
      state.text.endsWith('\n\n')&&/^\n+$/.test(field.value);
    if(atEnd&&!fragment&&(emptyEnd||macFinalGrid(items,end,'last'))){
      const box=node.getBoundingClientRect(),pane=scrollPane.getBoundingClientRect();
      if(box.bottom>pane.top&&box.top<pane.bottom){
        plan(end,end,{macEdge:'last'});
        return true;
      }
    }
    // A single final line break is outside the last parsed block.
    // Preserve the same explicit end stop created by mount(), without
    // inserting a newline, recreating the field, or changing selection.
    if(!fragment&&desktop&&window.__rillMac===true&&start===end&&end===state.text.length&&
       tail()===store.total-1&&items.every(b=>b.end<start))
      items.push({start,end,kind:'paragraph',html:'<p></p>'});
    // For ordinary blocks require an exact match. The Mac projection
    // can also recover list and quote markers.
    const kinds=['paragraph','heading','math'];
    if(desktop&&window.__rillMac===true){
      kinds.push('list','quote','table');
      // A complete, verified fence can use the regular code editor in
      // place. Carried fragments keep their independent literal handling.
      if(!fragment&&field.value.length<=65536&&completeFence(field.value))kinds.push('code');
    }
    let i=items.findIndex(b=>{
      if(!r.partial)return b.start===start&&b.end===end&&kinds.includes(b.kind);
      if(from<b.start||to>b.end)return false;
      if(fragment)return b.literal||b.gridPart;
      return b.kind===r.kind&&(prose?!sourceFragment(b):b.listPart||b.quotePart);
    });
    if(i<0&&!r.partial&&block.pendingRange){
      // A replacement made before the index arrived can already have
      // joined the two paragraphs. Keep the new caret in the joined text.
      i=items.findIndex(b=>b.start<=from&&to<=b.end&&b.end-b.start<=8192&&
        (b.macRange||from===to&&['paragraph','heading','quote','list'].includes(b.kind)&&!b.literal));
    }
    // Typing after a single trailing newline can turn an initially empty
    // end stop into the continuation of a paragraph. Map the selection in
    // document offsets before exposing that paragraph's preceding line.
    if(i<0&&!fragment&&block.pendingEnd&&start<end&&end===state.text.length&&state.text[start-1]==='\n')
      i=items.findIndex(b=>b.kind==='paragraph'&&b.start<start&&b.end===end&&!b.literal);
    if(i<0)return false;
    const reslice=start!==items[i].start||end!==items[i].end;
    const landing=atEnd&&!fragment?macBlocks.last(items[i]):null;
    const box=node.getBoundingClientRect(),pane=scrollPane.getBoundingClientRect();
    const shown=box.bottom>pane.top&&box.top<pane.bottom,keep=visible();
    // Only an untouched jump may trade the provisional textarea for
    // a cell. Input, a source selection or a blur cancels that intent.
    const replay=active.cellReplay;
    const cell=replay&&from===to&&to===replay.pos&&document.activeElement===field;
    if((atEnd||cell)&&shown&&(items[i].kind==='table'||items[i].gridPart)){
      plan(to,to,cell?{historyCell:replay.historyCell}:{macEdge:'last'});
      return true;
    }
    const top=()=>r.partial||reslice?caretY(field):node.getBoundingClientRect().top;
    const mark=shown?top():null;
    const parent=node.parentElement;
    observer.disconnect();
    for(const old of runs)if(old.node&&old.node!==parent)old.node.remove();
    for(const child of [...parent.children])if(child!==node)child.remove();
    runs=next;
    waiting=false;paper.removeAttribute('data-context-pending');
    Object.assign(block,items[i]);
    node.classList.replace('context-pending',block.kind);
    if(fragment&&block.kind==='code')node.classList.add('code-fragment');
    if(block.listPart)macLists.decorate(node,block);
    if(block.quotePart)macQuotes.decorate(node,block);
    if(reslice){
      active.start=block.start;active.end=block.end;
      field.value=state.text.slice(block.start,block.end);
      field.setSelectionRange(from-block.start,to-block.start,direction);
      markCaret();
    }
    if(landing!=null&&landing!==from){
      field.setSelectionRange(landing-block.start,landing-block.start);
      markCaret();
    }
    items[i]=block;r.items=items;
    reflow();
    mount(r,null,active);
    blocks=items;
    styleField();
    measure();
    if(shown)scrollPane.scrollTop+=top()-mark;
    else anchor(keep.pos,keep.dy);
    paint();
    if(shown)scrollPane.scrollTop+=top()-mark;
    schedule();
    return true;
  }
  // A late index describes the mounted window. While the scrollbar is in
  // a distant region, visible() can only return a clamped edge of that old
  // window. Finish the user's seek before rebuilding the old projection.
  function distantSeek(){
    return desktop&&window.__rillMac===true&&state.large&&layout&&
      layout.locate(scrollPane.scrollTop+height()*.4)!=null&&!visibleField();
  }
  function refreshContext(){
    if(!index||!head()||meta||state.raw)return;
    const first=head(),origin=index;
    index.lookup(first).then(ctx=>{
      if(origin!==index||!ctx||first!==head()||meta)return;
      meta=ctx;
      if(composing||state.raw||pageBusy)return;
      if(active||distantSeek()){schedule();return}
      settleContext();
    }).catch(err=>{if(origin===index&&first===head())notify('上下文读取失败 · '+err.message)});
  }
  function rangesFor(body,last){
    // Starting at the first byte avoids every prefix-dependent case. Cache
    // only Rust offsets, keyed by every variable input (including EOF).
    // Selection merges splice a fresh array, never the retained one.
    const first=head()===0;
    const cacheable=first&&!meta&&(state.dense&&last||state.large);
    const action=state.large&&!state.raw?'viewport':'';
    const inline=action==='viewport'&&desktop&&window.__rillMac===true&&state.inline;
    if(cacheable&&initialPlan?.body===body&&initialPlan.last===last&&
        initialPlan.action===action&&initialPlan.inline===inline)return initialPlan.ranges.slice();
    initialPlan=null;
    const {ranges}=call({op:'streamRanges',text:body,first,last,limit:4096,meta,action,inline});
    const maxUnits=state.large?256*1024:2*1024*1024;
    if(cacheable&&body.length<=maxUnits&&ranges.length<=4096){
      initialPlan={body,last,action,inline,ranges:ranges.slice()};
    }
    return ranges;
  }
  function prepareRuns(pos,end,resolving=false){
    const body=state.text;
    const last=tail()===store.total-1;
    const ranges=rangesFor(body,last);
    let bounded=state.raw?ranges:splitStreamTables(foldStreamBlocks(ranges,body,{last}),body,meta);
    if(!state.raw&&desktop&&window.__rillMac===true)bounded=keepCodeDelimiters(bounded,body);
    const groups=!state.raw&&typeof foldStreamImages==='function'?foldStreamImages(bounded,body):bounded;
    if(!groups.length)groups.push({start:0,end:0,lines:1,blocks:1,kind:'markdown'});
    if(pos!=null&&end>pos){
      const first=groups.findIndex(r=>r.end>pos);
      let last=groups.findIndex(r=>r.end>=end);
      // The first byte of the next paragraph is a real caret stop.
      // Include that paragraph for a selected break even when no glyph
      // from it was selected. Never absorb part of a split block.
      if(!state.raw&&desktop&&window.__rillMac===true&&last>=0&&last+1<groups.length&&
         end-pos<=8192&&body[end-1]==='\n'&&groups[last].end===end&&groups[last+1].start===end&&
         !groups[last].partial&&!groups[last+1].partial)last++;
      if(first>=0&&last>first){
        const a=groups[first],b=groups[last];
        // A range may straddle two render requests for one logical block.
        // Keep its ordinal and continuation context. During a late index
        // handoff never reinterpret unrelated partial blocks as Markdown.
        const shared=!state.raw&&desktop&&window.__rillMac===true&&a.partial&&b.partial&&
          ['list','quote','paragraph'].includes(a.kind)&&a.kind===b.kind&&
          a.blockStart===b.blockStart&&a.blockEnd===b.blockEnd;
        if(shared&&(!resolving||b.end-a.start<=streamBlockLimit))
          groups.splice(first,last-first+1,{...a,end:b.end});
        else if(!resolving||!groups.slice(first,last+1).some(r=>r.partial))
          groups.splice(first,last-first+1,{...a,end:b.end,kind:'markdown',partial:false});
      }
    }
    const {columns,lineHeight}=dimensions();
    const planned=!state.raw&&desktop&&window.__rillMac===true?macLists.prepare(groups,body,meta,last):groups;
    return planned.map(r=>({...r,height:estimateRun(r,columns,lineHeight,state.raw)}));
  }
  function plan(pos,end,opt={},keep=null){
    if(index&&!meta)meta=index.get(head())??null;
    waiting=!!(index&&head()&&!meta&&!state.raw);
    // A jump back to the start or a cached window doesn't issue another
    // lookup. Stop any abandoned prefix scan explicitly in that case.
    if(index&&!waiting)index.cancel();
    paper.toggleAttribute('data-context-pending',waiting);
    runs=prepareRuns(pos,end);
    // The first character typed above a split table shifts every source
    // row. Give the empty paragraph its own run so the first table run
    // shifts as a whole, including its header and subsequent fragments.
    const leading=opt.gridGap?.leading&&pos===0&&!head();
    if(leading)runs.unshift({start:0,end:0,height:32,kind:'markdown',
      items:[{start:0,end:0,kind:'paragraph',html:''}]});
    if(!average)average=clamp(runs.reduce((n,r)=>n+r.height,0)/store.pieces.length,30000,550000);
    observer.disconnect();
    if(pos!=null)releaseField();
    clearProjection();
    active=null;blocks=[];composing=false;
    reflow();
    const desired=pos??keep?.pos??0;
    const run=leading?runs[0]:runFor(opt.left&&desired?desired-1:desired);
    if(keep)anchor(keep.pos,keep.dy,keep.glyph);
    else if(desired>0||head()>0)anchor(desired,Math.min(120,height()*.3));
    else scrollPane.scrollTop=0;
    const focus=mount(run,pos==null?null:{pos,end,gridGap:opt.gridGap,macEdge:opt.macEdge});
    blocks=run.items;
    measure();
    if(focus){
      // A source range can span pipes or part of a data URI. A decoded
      // cell or alt-text input cannot represent these source offsets.
      const range=end>pos||opt.keepRange;
      activate(focus.node,focus,pos,end,{...opt,still:true,keepRange:range,imageSource:range||opt.imageSource});
      editCommands.orient(opt.direction);
      measure();
    }
    if(keep)anchor(keep.pos,keep.dy,keep.glyph);
    else if(desired>0||head()>0)anchor(desired,Math.min(120,height()*.3));
    // A multi-line preview cell collapses into a single-line input. The
    // old pixel anchor can now lie well below the end of the active grid.
    if(focus?.kind==='table'||active?.fragmentCell)
      focus.node.querySelector('.grid-editor :is(input,textarea.mac-grid-lines):focus')?.scrollIntoView({block:'nearest',inline:'nearest'});
    paint();
    // A preceding fragment can grow during paint. Correct the physical
    // row against its measured box after all visible fragments are mounted.
    if(keep?.glyph==='row'&&!focus&&!waiting)anchor(keep.pos,keep.dy,keep.glyph);
    // Painting a newly reached row can mount a preceding fragment and
    // correct its estimated height. Re-check against the measured layout.
    if(active?.fragmentCell)active.fragmentCell.input.scrollIntoView({block:'nearest',inline:'nearest'});
    // A virtual replan restores the previous reading position after the
    // grid has focused its input. Pin the clicked cell after measurement,
    // once the source-to-screen mapping above the table has settled.
    if(opt.macCell&&focus?.kind==='table'){
      const input=focus.node.querySelector('.grid-scroll :is(input,textarea.mac-grid-lines):focus');
      if(input)macGridAnchor(input,input.closest('.grid-scroll'),opt.macCell);
    }
    // A click keeps the old viewport where possible. The projected height
    // of a preceding long line can change by more than one screen when the
    // field mounts. Keep the clicked field in view after measuring it.
    if(focus&&!opt.still)showCaret();
    else if(focus&&active?.field&&document.activeElement===active.field){
      const box=active.field.getBoundingClientRect(),pane=scrollPane.getBoundingClientRect();
      if(box.bottom<=pane.top||box.top>=pane.bottom)showCaret();
    }
    refreshContext();
    schedule();
  }
  // Preserve measured neighbours on the first click. For text, edits
  // invalidate initialPlan. A code click identifies its exact live run
  // even far from page zero, where no initial plan is cached.
  function focusMounted(pos,end,opt){
    if(pos==null||active||!desktop||window.__rillMac!==true||state.raw||state.readOnly||
       waiting||loading||pageBusy||composing||switching)return false;
    const r=runFor(opt.left&&pos?pos-1:pos),b=r?.items?.[0];
    if(!r?.partial||r.items?.length!==1||!b?.node?.isConnected||
        b.start!==r.start||b.end!==r.end||
        pos<b.start||end>r.end||end<pos)return false;
    if(opt.codeHit){
      if(opt.codeHit!==b||r.kind!=='code'||!b.literal||b.kind!=='code'||pos!==end)return false;
    }else if(!state.large||r.kind!=='paragraph'||b.kind!=='paragraph'||sourceFragment(b)||
        initialPlan?.body!==state.text||initialPlan.action!=='viewport'||
        initialPlan.inline!==state.inline||Object.keys(opt).some(key=>key!=='still'))return false;
    const pane=scrollPane.getBoundingClientRect(),box=b.node.getBoundingClientRect();
    if(box.top>=pane.bottom||box.bottom<=pane.top)return false;
    const node=document.createElement('section');
    node.className=opt.codeHit?'block code code-fragment':'block paragraph';
    node.onclick=b.node.onclick;
    b.node.replaceWith(node);
    b.node=node;
    activate(node,b,pos,end,{still:true,keepRange:end>pos,imageSource:end>pos});
    measure();
    paint();
    if(!opt.still)showCaret();
    schedule();
    return true;
  }
  function drawFlow(pos,end,opt){
    streamSelection.clear();
    streamGridSelection.clear();
    if(!store){
      if(state.dense){
        // Ordinary documents retain their complete text and normal draft,
        // search and undo paths. Only their Markdown projection is virtual.
        store={total:1,pieces:[{page:0,start:0,get end(){return state.text.length}}],
          point:offset=>({page:0,offset}),local:p=>Math.min(p.offset,state.text.length),
          bind:()=>state.text,get text(){return state.text}};
      }else{
        store=createStreamStore(fileInfo);
        index=createFlowIndex(store);
        if(desktop&&window.__rillMac===true)visits=streamReading.visits();
      }
      paper.classList.add('continuous');
      observer=new ResizeObserver(()=>measure());
      average=0;
      plan(pos,end,opt);
      return;
    }
    if(focusMounted(pos,end,opt))return;
    const keep=visible();
    plan(pos,end,opt,keep);
  }
  function edit(start,end,value,typing){
    initialPlan=null;
    const change=state.dense?null:store.edit(start,end,value,typing,lineEndings.joining,lineEndings.insertAt);
    // An emptied field and its successor share an offset. The live
    // section, not that shared position, owns the next insertion.
    const owner=start===end&&runs.find(r=>r.items?.includes(active.block))||runFor(start);
    shiftFlowRuns(runs,owner,value.length-end+start);
    // Only this route is immediately followed by the field change hook,
    // which has both the original paragraph and its replacement.
    if(change?.changes.length)pageChanged.forEach(fn=>fn(change,undefined,'field'));
    failure=null;
  }
  async function move(first,count,fn,mode='scroll',replay=false,writer){
    const id=++serial;
    const locating=mode==='locate',owner=active,source=state.text,raw=state.raw;
    const a=owner?.field?.selectionStart,b=owner?.field?.selectionEnd;
    const focus=replay&&document.activeElement;
    const stale=()=>id!==serial||!store||composing||pageBusy||
      replay&&(focus!==document.activeElement||state.readOnly)||
      (locating||replay)&&(
      switching||owner!==active||source!==state.text||raw!==state.raw||
      a!==owner?.field?.selectionStart||b!==owner?.field?.selectionEnd);
    const prior=loading;
    loading={first,count,id};
    try{
      if(mode==='adjacent')loading.motion={...scrollTrack(),...readingPosition(),source,owner,wheel:0,held:0};
      // Queue the visible bytes first, even on a host that dispatches IPC
      // in order. Start context in the same turn to keep both reads in flight.
      // An arrow at the visible edge often requests the exact same
      // bytes as the scroll prefetch. Only the new request can bind them.
      const reuse=writer&&!pageEdits.size&&prior?.first===first&&prior.count===count;
      const incoming=loading.incoming=(reuse&&prior.incoming)||streamWindow.fetch(store,first,count);
      const cold=first&&index&&!state.raw&&!index.get(first)&&(!desktop||!pageEdits.size);
      const context=cold?index.lookup(first).catch(()=>null):null;
      const deadline=performance.now()+80;
      const ready=context&&!(desktop&&mode==='edit')?
        Promise.race([context,new Promise(resolve=>setTimeout(resolve,24))]):null;
      let records=await incoming;
      if(stale())return false;
      if(!state.raw&&typeof extendStreamImages==='function')records=await extendStreamImages(store,records);
      if(ready)await ready;
      if(stale())return false;
      // Only an explicit, non-editing jump can hold the existing viewport
      // briefly to skip an interim source frame. Scrolling and typing keep
      // their original deadlines, as do stalled or very long prefix scans.
      if(ready&&locating&&index.nearing(first)&&performance.now()<deadline){
        await Promise.race([context,new Promise(resolve=>setTimeout(resolve,deadline-performance.now()))]);
        if(stale())return false;
      }
      if(writer?.wait())await writer.wait();
      if(stale()||writer&&!writer.claim())return false;
      fn(records);
      return true;
    }catch(error){
      if(id===serial){failure={first,count};notify('无法显示该位置 · '+error.message)}
      return false;
    }finally{
      if(id===serial){
        loading=null;
        // A rejected or stale move may have superseded the old lookup.
        if(waiting&&!meta&&head()!==first)refreshContext();
      }
    }
  }
  function range(center){
    return streamWindow.range(center,store.total);
  }
  // Keep the current cell alive until both the neighbouring text and its
  // Markdown context are known. No provisional source textarea can take
  // the next keystroke. Superseded requests never bind a new viewport.
  async function focusCell(point,request,valid){
    if(!store||pageBusy||state.raw||state.readOnly||switching||composing)return false;
    const id=++serial,origin=store,source=state.text;
    const task=loading={id};
    const current=()=>id===serial&&origin===store&&source===state.text&&!composing&&
      !pageBusy&&!state.raw&&!state.readOnly&&!switching&&valid();
    try{
      if(request.remapped){
        // Earlier edits can move the row beyond the new page that
        // contains its old page origin. Walk just that bounded suffix.
        const limit=Math.min(store.total,point.page+16);
        while(point.page<limit){
          const [entry]=await store.fetch(point.page,1);
          if(!current())return false;
          const units=pagePlain(pageEdits.get(entry.page)?.text??entry.text,entry.page).length;
          if(point.offset<units)break;
          point={page:point.page+1,offset:point.offset-units};
        }
        if(point.page===limit)return false;
      }
      let at=store.local(point),first=head(),last=tail()===store.total-1;
      let records,body=source,context=meta;
      // A cell in a complete physical row needs at most the adjacent
      // run. Recenter only at an actual I/O boundary or after a save.
      if(state.large&&(at==null||first&&(!context||at<8192)||!last&&source.length-at<8192)){
        let count;
        [first,count]=range(point.page);
        records=await streamWindow.fetch(store,first,count);
        if(!current())return false;
        context=first?index.get(first)??await index.lookup(first):null;
        if(!current()||first&&!context)return false;
        const parts=records.map(entry=>pagePlain(pageEdits.get(entry.page)?.text??entry.text,entry.page));
        at=parts.slice(0,point.page-first).reduce((n,s)=>n+s.length,point.offset);
        body=parts.join('');
        last=first+count===store.total;
      }
      if(!current())return false;
      const target=streamGridPath.locate(body,at,request,{first:!first,last,meta:context});
      if(!target)return false;
      if(target.append){
        // Keep the original row mounted. The row operation validates its
        // physical line again and records the insertion as one undo step.
        if(!current())return false;
        request.append();
        return true;
      }
      // A saved row may have needed another page read. New marked text
      // still belongs to the input that stayed focused during that read.
      if(request.pendingInput?.marked){
        await new Promise(resolve=>request.pendingInput.settle(resolve));
        if(!current())return false;
      }
      const keep=records?null:visible();
      if(records){state.text=store.bind(records);meta=context}
      plan(target.pos,target.pos,{...target,still:true},keep);
      if(request.wholeRow!=null){
        const input=document.activeElement;
        if(active?.block.kind!=='table'||active.start!==at||state.text.slice(at,active.end)!==request.source||
            !input.matches('.grid-editor :is(input,textarea.mac-grid-lines)')||!active.node.contains(input)||input.value!==request.value||
            Number(input.dataset.row)!==request.wholeRow||Number(input.dataset.col)!==request.col)return false;
        input.setSelectionRange(...request.selection);
        return true;
      }
      return !!active?.fragmentCell;
    }catch(error){
      if(current())notify('无法定位表格单元格 · '+error.message);
      return false;
    }finally{
      if(loading===task){loading=null;schedule()}
    }
  }
  // A backward selection starts at its moving end. Its clipboard pages
  // omit the preceding page, which can determine whether a dollar sign
  // is math or literal code. Retain just the original bounded window,
  // with the matching incoming context, for the lifetime of this span.
  function selectionWindow(point){
    if(waiting||state.raw||store.local(point)==null||store.pieces.length>3)return;
    return {entries:store.pieces.map(p=>p.entry),context:meta};
  }
  // The selection buffer already has every affected raw page. Rebind the
  // caret in this task, before a following keystroke can leave the editor.
  function afterSpan(point,records,editing=true,reader){
    serial++;loading=failure=null;
    meta=reader?.context??null;
    state.text=store.bind(reader?.entries??spanWindow(point,records));
    const pos=store.local(point);
    state.caret=pos;
    if(editing)plan(pos,pos);
    else plan(null,null,{},{pos,dy:height()*.35});
  }
  function spanWindow(point,records){
    const [first,count]=range(point.page),entries=new Map();
    for(const p of store.pieces)entries.set(p.page,p.entry);
    for(const entry of records)entries.set(entry.page,entry);
    let start=point.page,last=point.page;
    while(start>first&&entries.has(start-1))start--;
    while(last+1<first+count&&entries.has(last+1))last++;
    return Array.from({length:last-start+1},(_,i)=>entries.get(start+i));
  }
  // A word, line or Markdown block may continue past the displayed bytes.
  // Read a neighbour on either side without committing an edit to a stale
  // field if the user moves the cursor, types or changes documents meanwhile.
  function expandSelection(){
    const field=active.field,a=cursor(),b=cursor(true),source=state.text;
    const first=Math.max(0,a.page-1),end=Math.min(store.total,b.page+2);
    if(first>=head()&&end<=tail()+1)return;
    if(end-first>16)throw Error('选区过长，请选择较小范围');
    const [start,stop]=selection();
    let applied=false;
    return move(first,end-first,records=>{
      if(active?.field!==field||state.text!==source||field.selectionStart!==start||
         field.selectionEnd!==stop||switching||state.readOnly)return;
      meta=null;
      state.text=store.bind(records);
      plan(store.local(a),store.local(b),{still:true});
      applied=true;
    }).then(()=>applied);
  }
  // Preview the neighbouring text before touching the mounted window.
  // A failed read, a stale caret or an unbounded cluster keeps the original
  // editor, selection and history exactly as they were.
  function readDeletion(point,prepare){
    const [first,count]=range(point.page);
    return move(first,count,records=>{
      const parts=records.map(r=>pagePlain(pageEdits.get(r.page)?.text??r.text,r.page));
      const pos=parts.slice(0,point.page-first).reduce((n,s)=>n+s.length,point.offset);
      const apply=prepare(parts.join(''),pos,first>0,first+count<store.total);
      if(!apply)return;
      meta=null;
      state.text=store.bind(records);
      plan(pos,pos,{still:true});
      apply();
    },'edit');
  }
  // Undo may change the mounted editor as well as a distant destination.
  // Reconcile it before any I/O. A keystroke during the read must never
  // put an undone page back into the edit map, even when that read fails.
  function refreshReplay(){
    const pieces=store.pieces;
    if(!pieces.some(p=>p.raw!==(pageEdits.get(p.page)?.text??p.entry.text)))return;
    const keep=visible(),view=store.point(keep.pos);
    const field=active?.field===document.activeElement?active.field:null;
    const a=field&&cursor(),b=field&&cursor(true);
    const body=state.text;
    let records=pieces;
    // A single undo can repopulate many empty pages. Use the normal
    // bounded range around the local editor while the target loads.
    if(records.length>16){
      const [first,count]=range((a??view).page);
      records=records.filter(p=>p.page>=first&&p.page<first+count);
      if(records[0].page!==head())meta=null;
    }
    state.text=store.bind(records.map(p=>p.entry));
    const local=point=>{
      const old=pieces[point.page-pieces[0].page],next=store.pieces[point.page-head()];
      if(!next)return null;
      return next.start+streamWindow.replayOffset(old.plain,next.plain,point.offset);
    };
    const pos=a&&local(a),end=b&&local(b);
    const same=field&&end!=null&&body.slice(active.start+field.selectionStart,active.start+field.selectionEnd)===
      state.text.slice(pos,end);
    keep.pos=local(view)??pos??0;
    state.caret=pos??keep.pos;
    plan(pos,same?end:pos,{still:true,keepRange:!!field,direction:field?.selectionDirection},keep);
  }
  async function jump(point,to=point,edit=true,valid=()=>true,opt={}){
    if(!store||pageBusy||composing||streamInput.hold())return false;
    let [first,count]=range(opt.macStep?.page??point.page);
    count=Math.max(count,to.page-first+1);
    const apply=records=>{
      if(!valid()||streamInput.hold())return;
      // Returning to a span moves only the viewport. Keep the same
      // selection proxy, clipboard buffer and direction through the read.
      if(opt.revealSpan){
        if(edit||opt.revealSpan!==streamSelection.current)return;
      }else streamSelection.clear();
      streamGridSelection.clear();
      // The context *before* this window is still valid when replaying
      // changes inside it, even when the first page's line count changed.
      if(!state.large||meta?.page!==records[0].page)meta=null;
      state.text=store.bind(records);
      const pos=store.local(point),end=store.local(to);
      state.caret=pos;
      // Read-only reopen records the first visible paragraph. Centering
      // that point would move the next capture backwards on every reopen.
      const dy=opt.readingTop?0:height()*.35;
      plan(edit?pos:null,end,opt,edit?null:{pos,dy});
      if(point.offset===Infinity)scrollPane.scrollTop=layout.extent;
      if(!pos&&!first)scrollPane.scrollTop=0;
      paint();
      if(!edit&&point.offset!==Infinity&&(pos||first)){
        anchor(pos,dy);
        paint();
      }
    };
    // A redo can create a gap whose near endpoint is still mounted but
    // whose opposite neighbour is needed to reconstitute this paragraph.
    // At a cached window's left edge, local zero can be in the middle of
    // a paragraph. Bind its preceding page before positioning the reader.
    // Otherwise the first visible source unit can masquerade as file zero.
    const preceding=desktop&&window.__rillMac===true&&state.large&&!edit&&
      point.offset===0&&point.page>first&&point.page===head();
    const missing=opt.macStep||preceding||count>3&&(head()>first||tail()<first+count-1);
    if(!missing&&store.local(point)!=null&&store.local(to)!=null){
      serial++;loading=null;
      // Undoing a deletion may have repopulated dozens of blank pages.
      const restored=state.large&&store.pieces.some(p=>!p.plain&&p.raw!==(pageEdits.get(p.page)?.text??p.entry.text));
      const pieces=restored?store.pieces.filter(p=>p.page>=first&&p.page<first+count):store.pieces;
      apply(pieces.map(p=>p.entry));return true;
    }
    if(opt.replay&&state.large){
      const saved=opt.reader;
      if(saved?.store===store&&count<=3){
        const pages=saved.entries.filter(p=>p.page>=first&&p.page<first+count);
        if(pages[0]?.page<=point.page&&pages.at(-1).page>=to.page){
          serial++;loading=null;
          apply(pages);
          return true;
        }
      }
      refreshReplay();
    }
    const writer=(opt.macEdge||opt.macStep)&&macReadInput.start(opt.macStep?.key);
    const ok=await move(first,count,apply,edit?'edit':'locate',opt.replay,writer);
    // A failed read must also let the input method confirm its candidate
    // before offering the committed text for recovery.
    if(writer?.wait())await writer.wait();
    writer?.finish(ok);
    return ok;
  }
  function schedule(){if(!frame&&store)frame=requestAnimationFrame(update)}
  // An active table has cell inputs rather than an editor textarea. Keep
  // the original controls until the table leaves view or editing finishes.
  function visibleGrid(){
    if(!state.large||!active||active.block.kind!=='table'&&!active.fragmentCell||active.field)return false;
    const grid=active.node.querySelector('.grid-editor:focus-within');
    if(!grid)return false;
    const rect=grid.getBoundingClientRect(),view=scrollPane.getBoundingClientRect();
    return rect.bottom>view.top&&rect.top<view.bottom;
  }
  // There is no DOM range for the active textarea. A short tail can
  // become part of a much taller run at the next window boundary.
  // Measure on rebind only, never during ordinary scrolling.
  function wrappedCaret(){
    const field=active?.field;
    if(!field||field!==document.activeElement||field.textLength>8192||!wrappedText(active.block)||
       !runFor(active.start)?.partial&&field.offsetHeight<=height()/2)return;
    const view=scrollPane.getBoundingClientRect(),y=caretY(field);
    if(y>=view.top&&y<=view.bottom)return y;
  }
  function visibleField(){
    if(!active?.field)return false;
    const box=active.node.getBoundingClientRect(),view=scrollPane.getBoundingClientRect();
    return box.bottom>view.top&&box.top<view.bottom;
  }
  // Do not show an empty strip beyond the last measured row while the
  // next page is in flight. The held pixels are applied once on rebind.
  function pendingWheel(hold){
    const mark=loading?.motion;
    if(!mark?.wheel||mark.source!==state.text||
       streamSelection.current||streamGridSelection.current)return;
    const view=scrollTrack();
    const min=head()?Math.ceil(layout.base):0;
    const max=tail()<store.total-1?Math.floor(layout.end-view.height):view.span;
    if(max<=min||!mark.held&&view.top>=min&&view.top<=max)return;
    // Let a visible caret keep its measured position. Once the field
    // leaves the screen it can be parked independently of the reader.
    if(visibleField())return;
    const travel=streamReading.continuedWheel(mark,view,mark.wheel,active);
    if(!travel)return;
    if(hold){
      const top=clamp(view.top,min,max);
      if(top!==view.top){
        scrollPane.scrollTop=top;
        mark.held+=view.top-scrollPane.scrollTop;
      }
    }
    return travel;
  }
  function update(){
    frame=0;
    if(!store||!layout||pageBusy||composing)return;
    if(visibleGrid()){paint();return}
    if(waiting&&meta&&!state.raw&&!distantSeek()){
      if(!active){settleContext();return}
      if(!switching&&!active.contextChecked){
        active.contextChecked=true;
        if(settleField())return;
      }
    }
    if(!state.raw&&!loading&&!failure&&tail()<store.total-1&&typeof needStreamImages==='function'&&
        needStreamImages(state.text)&&!store.triedImage){
      const pieces=store.pieces;
      store.triedImage=true;
      move(head(),Math.min(pieces.length,16),records=>{
        if(records.length<=pieces.length||pieces!==store.pieces||visibleGrid())return;
        const view=visible(),caret=active?.field?cursor():null,last=caret?cursor(true):null;
        state.text=store.bind(records);
        plan(caret?store.local(caret):null,last?store.local(last):null,
          {still:true,direction:active?.field?.selectionDirection},view);
      }).then(schedule);
      return;
    }
    pendingWheel(true);
    const y=scrollPane.scrollTop,h=height();
    const target=layout.locate(y+h*.4);
    const outside=target!=null;
    if(outside&&parked&&seekParked())return;
    const visit=outside&&revisit();
    let center;
    if(outside)center=clamp(Math.floor(target),0,store.total-1);
    else{
      paint();
      if(revealParked())return;
      if(scrollPane.scrollTop<layout.base+3*h&&head()>0)center=head();
      else if(scrollPane.scrollTop+4*h>layout.end&&tail()<store.total-1)center=tail()+1;
      else return;
    }
    const viewRange=visit?[visit.mark.first,visit.mark.count]:range(center);
    const next=visibleField()?streamWindow.retain(viewRange,cursor().page,cursor(true).page):viewRange;
    if(!next)return;
    const [first,count]=next;
    if(first===head()&&count===store.pieces.length)return;
    if(loading||failure?.first===first&&failure.count===count)return;
    const moving=!outside&&state.large&&desktop&&window.__rillMac===true&&
      !streamSelection.current&&!streamGridSelection.current;
    move(first,count,records=>{
      if(visibleGrid())return;
      const y=scrollPane.scrollTop;
      const travel=pendingWheel(false);
      const goal=travel?null:layout.locate(y+h*.4);
      const bottom=y+h>=scrollPane.scrollHeight-2;
      const view=travel||(goal==null?readingPosition():visible()),old=store.point(view.pos);
      const caret=active?.field?cursor():null,last=caret?cursor(true):null;
      const retain=caret&&visibleField();
      // A keypress or a new selection can race this read. Recompute its
      // range instead of binding a window that cannot represent the caret.
      if(retain&&(caret.page<first||last.page>=first+count)){schedule();return}
      // The thumb can move while the file read is pending. Only restore
      // a measured frame if it still describes the requested location.
      const back=goal!=null&&revisit();
      if(visit?.mark!==back?.mark){schedule();return}
      if(!back&&goal!=null&&(Math.floor(goal)<first||Math.floor(goal)>first+count)){schedule();return}
      if(goal==null&&(old.page<first||old.page>=first+count)){schedule();return}
      if(goal==null&&outside){schedule();return}
      const mark=retain&&goal==null?wrappedCaret():null;
      if(goal!=null&&!active&&lastRead)visits.remember(lastRead);
      if(!retain){streamSelection.remember();parkField()}
      state.text=store.bind(records);meta=null;
      let keep;
      if(back)keep={pos:back.mark.pos,dy:back.mark.dy-back.delta};
      else if(goal!=null){
        const page=clamp(Math.floor(goal),first,first+count-1);
        const piece=store.pieces[page-first];
        const pos=piece.start+Math.round(piece.plain.length*(goal-page));
        keep={pos,dy:h*.4};
      }else keep={pos:store.local(old),dy:view.dy,glyph:view.glyph};
      const pos=retain?store.local(caret):null;
      state.caret=pos??keep.pos;
      plan(pos,pos==null?null:store.local(last),{still:true,direction:active?.field?.selectionDirection},keep);
      if(y<=0&&first===0)scrollPane.scrollTop=0;
      else if(bottom&&tail()===store.total-1)scrollPane.scrollTop=layout.extent;
      else if(mark!=null&&pos!=null&&active?.field===document.activeElement)
        scrollPane.scrollTop+=caretY(active.field)-mark;
      paint();
    },moving?'adjacent':'scroll').then(ok=>{if(ok)schedule()});
  }
  hooks.start.push(()=>{
    if(desktop&&window.__rillMac===true){
      scrollPane.addEventListener('wheel',event=>{
        const mark=loading?.motion;
        if(!mark||event.defaultPrevented||event.ctrlKey||event.metaKey||event.deltaMode!==0||!event.deltaY)return;
        // A reversal scrolls back into the visible text immediately.
        if(mark.held*event.deltaY<0){loading.motion=null;return}
        mark.wheel+=event.deltaY;
      },{passive:true});
      for(const type of ['keydown','beforeinput','input','compositionstart','paste','cut','copy'])
        window.addEventListener(type,resumeInput,true);
      document.addEventListener('focusin',e=>{
        if(parked&&e.target!==parked.field&&e.target.id!=='mac-save-input')releaseField();
      },true);
    }
    pageReset.push(()=>{reset();state.dense=false});
    pageChanged.push((t,replay)=>{
      if(!index)return;
      visits?.clear();lastRead=null;
      const changes=(t??replay)?.changes;
      const first=changes?.length?changes.reduce((a,c)=>Math.min(a,c.page),Infinity):0;
      index.invalidate(first,waiting&&!meta&&first===head());
      if(first<head())meta=null;
    });
    scrollPane.addEventListener('scroll',schedule,{passive:true});
    // The grid owns its own input events. Include it in the same guard
    // as editor textareas before a late read can dismount the active cell.
    const gridComposition=event=>{
      if((active?.block?.kind==='table'||active?.fragmentCell)&&active.node.contains(event.target)&&event.target.closest('.grid-editor'))
        composing=event.type==='compositionstart';
    };
    paper.addEventListener('compositionstart',gridComposition,true);
    paper.addEventListener('compositionend',gridComposition,true);
    paper.addEventListener('compositionend',schedule);
    window.addEventListener('resize',schedule);
  });
  hooks.key.push((e,key,mod)=>{
    const macMove=desktop&&window.__rillMac===true&&e.metaKey&&!e.ctrlKey&&!e.altKey&&!e.shiftKey&&
      !state.raw&&!state.readOnly&&!switching&&!pageBusy&&!streamSelection.current&&
      (e.target===document.body||e.target===active?.field||e.target.matches('#paper .grid-editor :is(input,textarea.mac-grid-lines)'))&&
      ['home','end','arrowup','arrowdown'].includes(key);
    if(macMove){
      e.preventDefault();
      const end=key==='end'||key==='arrowdown',opt={macEdge:end?'last':'first'};
      if(state.large||state.dense){
        jump({page:end?store.total-1:0,offset:end?Infinity:0},undefined,true,undefined,opt);
      }else{
        const at=end?state.text.length:0;
        draw(at,at,opt);
      }
      return true;
    }
    if((!state.large&&!state.dense)||e.target.closest('input:not([type=checkbox]),dialog')||e.shiftKey)return false;
    // At a textarea boundary Home/End can fall through to a native page
    // scroll. It may unmount the field after IME input has already begun.
    // Preserve normal line movement, selection and document shortcuts.
    if(!mod&&!e.altKey&&(key==='home'||key==='end')&&e.target===active?.field){
      const edge=key==='home'?0:e.target.value.length;
      if(e.target.selectionStart===edge&&e.target.selectionEnd===edge){
        e.preventDefault();return true;
      }
    }
    if(mod&&(['home','end'].includes(key)||e.metaKey&&['arrowup','arrowdown'].includes(key))){
      e.preventDefault();
      const end=key==='end'||key==='arrowdown';
      jump({page:end?store.total-1:0,offset:end?Infinity:0},undefined,!state.readOnly);
      return true;
    }
    return false;
  });
  return {reset,draw:drawFlow,cachedContext:page=>index?.get(page),readContext:page=>index?.lookup(page),
    resumeField,releaseField,replayWindow,parkedSource,get parkedField(){return parked?.field},
    readingBookmark,restoreReading,
    edit,cursor,jump,adjacent,paragraphEnd,inspectBlock,focusCell,afterSpan,selectionWindow,revealSelection,expandSelection,readDeletion,schedule,remeasure,holdField,
    // A pending or partially rendered paragraph may bypass renderMathRun
    // after history binds a new page window. The previous plan's UTF-16
    // boundaries no longer identify this text, even at the same length.
    ownsRanges:cache=>!!cache&&cache.store===store&&cache.runs===runs&&runs.at(-1)?.end===state.text.length,
    get reading(){return !!loading},get percent(){return position},get store(){return store}};
})();
