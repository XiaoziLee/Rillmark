// Keep the preferred screen column while crossing editable paragraphs. Let
// the textarea move between its own physical and wrapped lines. Only measure
// the source and the immediate destination, never the whole manuscript.
const {sameEditorRow,leaveFormulaAtColumn,sourceColumn,edgeCodePosition,codeColumn}=(()=>{
  let goal,passage;
  const reset=()=>{goal=passage=null};
  for(const event of ['pointerdown','beforeinput','input','compositionstart','resize'])window.addEventListener(event,reset,true);
  document.addEventListener('keydown',event=>{
    // Releasing and pressing Shift between arrows does not move the
    // endpoint. Retain its preferred column through a shorter item.
    const prose=macRanges.supports(active?.block)||event.target?.id==='stream-selection';
    if(event.key==='Shift'&&prose)return;
    if(!['ArrowUp','ArrowDown'].includes(event.key)||event.shiftKey&&!prose||
       event.altKey||event.metaKey||event.ctrlKey)reset();
  },true);
  function measure(field,value,run){
    if(value.length>16384||/[\u0590-\u08ff\u202a-\u202e\u2066-\u2069]/.test(value))return;
    const style=getComputedStyle(field),height=parseFloat(style.lineHeight);
    if(!field.clientWidth||!height||style.direction!=='ltr')return;
    const mirror=document.createElement('div');
    mirror.setAttribute('aria-hidden','true');
    Object.assign(mirror.style,{position:'fixed',top:'0',left:'0',pointerEvents:'none',visibility:'hidden',
      boxSizing:'border-box',width:field.clientWidth+'px',padding:style.padding,font:style.font,
      fontKerning:style.fontKerning,letterSpacing:style.letterSpacing,whiteSpace:style.whiteSpace,
      wordBreak:style.wordBreak,overflowWrap:style.overflowWrap,tabSize:style.tabSize,textAlign:style.textAlign,
      lineHeight:style.lineHeight});
    // A zero-width final character gives an empty last line a measurable box.
    const node=document.createTextNode(value+'\u200b'),range=document.createRange();
    mirror.append(node);document.body.append(mirror);
    function point(index){
      range.setStart(node,index);range.collapse(true);
      const boxes=range.getClientRects(),box=boxes[boxes.length-1];
      if(box?.height)return {x:box.left,y:box.top+box.height/2};
      range.setEnd(node,index+1);
      const next=range.getBoundingClientRect();
      return {x:next.left,y:next.top+next.height/2};
    }
    try{return run(point,height/2)}
    finally{mirror.remove()}
  }
  function nearest(field,value,up,x,relative=false){
    return measure(field,value,(point,tolerance)=>{
      if(relative)x+=point(0).x;
      const edge=up?value.length:0,y=point(edge).y;
      let best=edge,distance=Infinity,i=edge;
      // Stop when the first/last line ends, or when passing the desired X.
      for(let step=0;step<1024;step++){
        const p=point(i);
        if(Math.abs(y-p.y)>tolerance)break;
        const delta=Math.abs(p.x-x);
        if(delta<distance){distance=delta;best=i}
        if((up?p.x<=x:p.x>=x)||(up?i===0:i===value.length))break;
        const cluster=graphemeAt(value,up?i-1:i);
        if(!cluster)break;
        i=cluster[up?0:1];
      }
      return best;
    });
  }
  function visualRow(value,block,at,up){
    const plan=block.macRange?macRanges.layout(block,value):macBlocks.describe(value,block);
    if(!plan||plan.waiting)return;
    const rows=macBlocks.visible(plan);
    const index=at==null?(up?rows.length-1:0):rows.findIndex(r=>r.start<=at&&r.end>=at);
    const row=rows[index];
    if(row)return {row,next:rows[index+(up?-1:1)],text:value.slice(row.body,row.end)};
  }
  hooks.key.push((event,key,mod)=>{
    if(!['arrowup','arrowdown'].includes(key)||mod||event.altKey||pageBusy||switching||
       state.raw||state.readOnly||
       composing||event.isComposing||event.keyCode===229||event.target.hasAttribute('aria-controls'))return false;
    const up=key==='arrowup';
    const extend=()=>macRanges.vertical(event,anchor=>move(event,up,anchor));
    if(event.shiftKey&&macRanges.streamMove(event,extend,edge=>readerColumn(edge,up)))return true;
    if(!active?.field||active.field!==event.target)return false;
    if(event.shiftKey)return extend();
    return move(event,up);
  });
  // Reuse the reader's actual glyph boxes for a long disk selection.
  // Keep only the preferred column and the expected next caret, never
  // the old (potentially multi-megabyte) selection or a recycled DOM node.
  function readerColumn({item,block,plan,row,text,box,raw,walk},up){
    const {anchor,focus,store}=item;
    const ongoing=goal?.anchor===anchor&&goal.store===store&&!streamSpan.compare(goal.point,focus);
    const screenX=ongoing?goal.screenX:box.left;
    const line=pickColumn(walk(up),up,screenX,box.top+box.height/2,true);
    let pos;
    if(line!=null)pos=block.start+raw(line);
    else{
      const rows=macBlocks.visible(plan),next=rows[rows.indexOf(row)+(up?-1:1)];
      if(next)pos=paintedColumn(block,text,next,up,screenX,true);
      else{
        const target=flow.adjacent(block,up);
        if(!macRanges.continues(block,target,up))return;
        const value=state.text.slice(target.start,target.end);
        if(!canMeasure(target,value))return;
        const edge=visualRow(value,target,null,up)?.row??{body:0,end:value.length};
        pos=paintedColumn(target,value,edge,up,screenX,true);
      }
    }
    if(pos==null)return;
    goal={anchor,store,point:store.point(pos),screenX};
    return pos;
  }
  function move(event,up,fixed){
    const field=active.field,at=field.selectionStart;
    const mac=desktop&&window.__rillMac===true&&!sourceFragment(active.block);
    function extend(pos,x,screenX){
      macRanges.select(event,fixed,pos);
      if(active?.field)goal={field:active.field,at:pos-active.start,x,screenX};
      return true;
    }
    // A click opens the entire TeX body selected. Only that exact range
    // can leave in one key. Respect partial selections and snippet stops.
    const picked=mac&&active.inlineEquation?.start===at&&active.inlineEquation.end===field.selectionEnd&&
      field.selectionEnd>at&&!active.mathUI?.session;
    if(field.selectionEnd!==at&&!picked)return false;
    const visual=visualRow(field.value,active.block,at,up);
    if(!visual&&active.block.kind!=='paragraph')return false;
    const body=visual?.text??field.value;
    const anchor=picked&&active.node.querySelector('.mac-inline-tex .mac-text-selection');
    const box=picked?Array.from(anchor?.getClientRects()??[]).at(up?0:-1):mac&&projectedCaretBox(field);
    if(active.inlineEquation&&!box)return false;
    // Expanding inline TeX puts the caret after its opening delimiter.
    // Its new position sets the column for the next Up or Down.
    const ongoing=!active.inlineEquation&&goal?.field===field&&goal.at===at;
    const left=mac?field.getBoundingClientRect().left:0;
    // The projected row may occupy one line while its hidden URL spans
    // several source lines. Only the painted edge can answer in that case.
    const projected=box?.height&&!/[\u0590-\u08ff\u202a-\u202e\u2066-\u2069]/.test(body);
    let column;
    if(projected){
      const sheet=active.node.querySelector('.inline-sheet');
      const origin=box.top+box.height/2;
      const x=picked&&!up?left:ongoing?goal.screenX??box.left:box.left;
      // A continuing quote may include paragraph spacing below the last
      // line. Use the real row edge so padding never traps a Down arrow.
      const edge=active.block.quotePart&&!visual?.next&&sheet.querySelector('.inline-caret')?.closest('.mac-quote-line');
      const rect=(edge||sheet).getBoundingClientRect();
      const outer=Math.abs(origin-(up?rect.top:rect.bottom))<=box.height*1.1;
      if(!outer||visual?.next){
        const row=visual?.next??visual?.row;
        const limit=up?row?.body??0:row?.end??field.value.length;
        const pos=pickColumn(localInline.arrowRuns(sheet,up,limit,anchor?.firstChild),up,x,origin,fixed!=null);
        if(pos!=null&&pos!==at){
          if(fixed!=null)return extend(active.start+pos,x-left,x);
          event.preventDefault();field.setSelectionRange(pos,pos);markCaret();styleField();showCaret();
          goal={field,at:pos,x:x-left,screenX:x};
          return true;
        }
      }
      if(visual?.next||outer)column=x-left;
    }else column=measure(field,body,(point,tolerance)=>{
      const caret=point(Math.max(0,at-(visual?.row.body??0))),edge=point(up?0:body.length);
      if(Math.abs(caret.y-edge.y)>tolerance)return;
      return ongoing?goal.x:caret.x;
    });
    if(column==null){reset();return false}
    const screenX=mac?picked?left+column:(ongoing?goal.screenX:box?.left)??left+column:undefined;
    if(visual?.next){
      const row=visual.next,offset=nearest(field,field.value.slice(row.body,row.end),up,column);
      if(offset==null)return false;
      const pos=row.body+offset;
      if(fixed!=null)return extend(active.start+pos,column,screenX);
      event.preventDefault();field.setSelectionRange(pos,pos);markCaret();styleField();showCaret();
      goal={field,at:pos,x:column,screenX};
      return true;
    }
    // Do the extra lookup only when leaving the first/last visual row.
    // Offscreen fields may have no DOM neighbour at the correct offset.
    const index=blocks.indexOf(active.block);
    if(index<0)return false;
    const neighbor=state.large||state.dense?flow.adjacent(active.block,up):blocks[index+(up?-1:1)];
    if(!neighbor&&mac&&fixed==null&&macStepOutside(up?'arrowup':'arrowdown')){
      event.preventDefault();return true;
    }
    if(fixed!=null&&!macRanges.continues(active.block,neighbor,up))return false;
    if(macRule.pick(neighbor)){event.preventDefault();reset();return true}
    if(mac&&enterMacCode?.(neighbor,up)){event.preventDefault();reset();return true}
    const tex=macBlocks.equationEdge(neighbor,up);
    if(tex!=null){
      // Enter the equation at its body boundary, even if it is far
      // from the preferred screen column. Keep both positions distinct.
      const from=active.start;
      event.preventDefault();reset();draw(tex,tex,{left:up});
      if(active?.field)passage={field:active.field,screenX,from,at,up};
      return true;
    }
    const math=neighbor?.node?.querySelector('math');
    if(!neighbor||math&&!mac||neighbor.node?.querySelector('.figure,.image-missing,.doc-toc,img,video,audio')||
       !neighbor.node&&/<(?:img|video|audio|math)\b|!\[/.test(neighbor.html||''))return false;
    const text=state.text.slice(neighbor.start,neighbor.end);
    const dest=visualRow(text,neighbor,null,up);
    if(neighbor.kind!=='paragraph'&&!dest)return false;
    const element=dest?neighbor.node?.querySelector('h1,h2,h3,h4,h5,h6,p,li'):
      visual?neighbor.node?.querySelector('p'):null;
    let pos;
    if(mac&&canMeasure(neighbor,text)){
      const row=dest?.row??{body:0,end:text.length};
      pos=paintedColumn(neighbor,text,row,up,screenX,fixed!=null);
    }
    if(pos==null){
      if(math)return false; // Never guess an offset in unverified TeX.
      const offset=nearest(element??field,dest?.text??text,up,column);
      if(offset==null)return false;
      pos=neighbor.start+(dest?.row.body??0)+offset;
    }
    if(fixed!=null)return extend(pos,column,screenX);
    event.preventDefault();
    if(!focusParagraph(neighbor,pos,false))draw(pos,pos,{left:up});
    if(active?.field)goal={field:active.field,at:active.field.selectionStart,x:column,screenX};
    return true;
  }
  hooks.start.push(()=>resetHooks.push(reset));
  // The Mac equation editor also needs to distinguish the first or
  // last visible row from an internal soft wrap before moving focus.
  const sameEditorRow=(field,a,b)=>measure(field,field.value,(point,tolerance)=>{
    const first=point(a),last=point(b);
    if(first.y&&last.y)return Math.abs(first.y-last.y)<=tolerance;
  });
  // Measure only the edge row actually painted by WebKit. A source
  // mirror would count the heading marks, checkbox and list indentation as
  // ordinary glyphs, and cannot match a mixture of font sizes or weights.
  function paintedColumn(block,text,row,up,x,selecting=false){
    const line=macRanges.readerRow(block,text,row);
    if(!line)return;
    const {runs,raw}=line;
    const pos=pickColumn(up?runs.reverse():runs,up,x,undefined,selecting);
    if(pos!=null)return block.start+raw(pos);
  }
  // The inactive block starts at the outer line. In the live editor the
  // walker starts at the caret. Skip the rest of its line before comparing
  // glyphs on the next one, in either direction.
  function pickColumn(runs,up,x,origin,selecting=false){
    const range=document.createRange();
    let y,best,bestX,distance=Infinity,budget=1024;
    for(const {node,from,start,end,to,body,glyph} of runs){
      if(node.nodeType!==3){
        // A rendered radical or fraction has no character-by-character
        // relationship to TeX. Enter its verified body as one unit.
        const rect=node.getBoundingClientRect(),mid=rect.top+rect.height/2;
        if(!rect.height)return;
        if(origin!=null&&(up?origin-mid:mid-origin)<=rect.height*.55)continue;
        y??=mid;
        if(Math.abs(mid-y)>rect.height*.55)return best;
        if(x>rect.left&&x<rect.right){
          // A Shift range must not cut between an opening delimiter
          // and the TeX body. Plain arrows still enter the expression.
          if(glyph||selecting)return x-rect.left<rect.width/2?from:to;
          return body;
        }
        const edge=x<=rect.left?rect.left:rect.right;
        const delta=Math.abs(edge-x);
        if(delta<distance){best=x<=rect.left?from:to;distance=delta;bestX=edge}
        if(up?edge<=x:edge>=x)return best;
        continue;
      }
      if(end<=start)continue;
      let i=up?end:start;
      while(budget-->0){
        range.setStart(node,i);range.collapse(true);
        const rect=Array.from(range.getClientRects()).at(-1);
        if(!rect?.height)return best;
        const mid=rect.top+rect.height/2;
        if(origin==null||(up?origin-mid:mid-origin)>rect.height*.55){
          y??=mid;
          if(Math.abs(mid-y)>rect.height*.55)return best;
          const delta=Math.abs(rect.left-x);
          // At a shared edge prefer the following glyph, so the same
          // column enters (or leaves) emphasis identically from either side.
          if(delta<distance||!up&&bestX===rect.left){
            best=from+i;distance=delta;bestX=rect.left;
          }
          if(up?rect.left<=x:rect.left>=x&&i!==end)return best;
        }
        if(up?i===start:i===end)break;
        const cluster=graphemeAt(node.data,up?i-1:i);
        if(!cluster)return;
        i=cluster[up?0:1];
        if(i<start||i>end)return;
      }
      if(budget<0)return;
    }
    return best;
  }
  // Keep unmounted or ambiguous blocks and bidirectional runs at their
  // content boundary. A Home at the beginning of TeX aims at the beginning
  // of a structured row, before the card's horizontal padding.
  function canMeasure({kind,node,literal},text){
    return text.length>0&&text.length<=16384&&!literal&&node?.isConnected&&
      ['paragraph','heading','quote','list'].includes(kind)&&
      !node.querySelector('math[display=block],img,.image-missing,.doc-toc,.footnote-ref,video,audio,pre')&&
      !/[\u0590-\u08ff\u202a-\u202e\u2066-\u2069]/.test(text)&&getComputedStyle(node).direction==='ltr';
  }
  function formulaDestination(field,at,neighbor,up,screenX){
    if(!desktop||window.__rillMac!==true||!active.node.querySelector('.mac-equation'))return;
    const text=state.text.slice(neighbor.start,neighbor.end);
    if(!canMeasure(neighbor,text))return;
    const structured=neighbor.kind!=='paragraph';
    const row=structured?visualRow(text,neighbor,null,up)?.row:{body:0,end:text.length};
    if(!row||row.end<=row.body)return;
    if(screenX==null){
      const x=measure(field,field.value,point=>point(at).x);
      if(!Number.isFinite(x))return;
      screenX=field.getBoundingClientRect().left+(structured&&field.value[at-1]==='\n'?0:x);
    }
    return paintedColumn(neighbor,text,row,up,screenX);
  }
  function leaveFormulaAtColumn(field,at,neighbor,up){
    const entry=passage?.field===field?passage:null;
    reset();
    const tex=entry&&macBlocks.equationEdge(neighbor,up);
    if(tex!=null){
      draw(tex,tex,{left:up});
      if(active?.field)passage={...entry,field:active.field};
      return true;
    }
    // A reversal must also preserve which side of a hidden inline
    // delimiter the cursor occupied. Drop the anchor on any edit.
    const back=entry&&entry.up!==up&&entry.from===neighbor.start&&entry.at<=neighbor.end-neighbor.start;
    const pos=back?neighbor.start+entry.at:formulaDestination(field,at,neighbor,up,entry?.screenX);
    if(pos==null)return false;
    draw(pos,pos,{left:up});
    if(entry&&active?.field){
      const next=active.field;
      goal={field:next,at:next.selectionStart,x:entry.screenX-next.getBoundingClientRect().left,
        screenX:entry.screenX};
    }
    return true;
  }
  // Formula and code cards have different padding. Keep the distance
  // from the first visible character, independent of the blank field
  // between them and of any opening delimiter on that same line.
  function sourceColumn(field,start){
    const at=field.selectionStart,text=field.value;
    const base=at?text.lastIndexOf('\n',at-1)+1:0,nl=text.indexOf('\n',at);
    return measure(field,text.slice(base,nl<0?text.length:nl),(point,tolerance)=>{
      const caret=point(at-base),first=point(Math.max(0,start-base));
      return Math.max(0,caret.x-(Math.abs(first.y-caret.y)<=tolerance?first:point(0)).x);
    });
  }
  function edgeCodePosition(field,start,end,up,x){
    const text=field.value;
    const first=up?Math.max(start,text.lastIndexOf('\n',end-1)+1):start;
    const nl=up?end:text.indexOf('\n',start);
    const row=text.slice(first,nl<0?end:Math.min(end,nl));
    const shift=nearest(field,row,up,x,true);
    if(shift!=null)return first+shift;
  }
  // Each side of a virtual code seam uses the same font, width, tab
  // stops and padding. Measure the target physical line, including wraps.
  function codeColumn(field,at,line,up){
    const x=measure(field,field.value,point=>point(at).x);
    if(Number.isFinite(x))return nearest(field,line,up,x);
  }
  return {sameEditorRow,leaveFormulaAtColumn,sourceColumn,edgeCodePosition,codeColumn};
})();
