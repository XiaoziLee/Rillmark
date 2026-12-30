// A hidden paragraph or item marker is one selectable break. Keep the
// native field in source coordinates, with a fixed anchor in either direction.
const macRanges=(()=>{
  function select(event,anchor,focus){
    event.preventDefault();
    const left=Math.min(anchor,focus),right=Math.max(anchor,focus);
    const direction=focus<anchor?'backward':'forward';
    if(left<active.start||right>active.end)draw(left,right,{keepRange:true,direction,still:true});
    const f=active?.field;
    if(!f||left<active.start||right>active.end)return true;
    f.setSelectionRange(left-active.start,right-active.start,direction);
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
    const {f,plan}=info,items=list(plan);
    if(!items&&plan.tag!=='blockquote')return false;
    const back=f.selectionDirection==='backward';
    const anchor=active.start+(back?f.selectionEnd:f.selectionStart);
    const at=back?f.selectionStart:f.selectionEnd;
    const rows=macBlocks.visible(plan),i=rows.findIndex(r=>(left?r.body:r.end)===at);
    const valid=row=>items?row?.level!=null:row?.depth!=null&&!row.draft;
    if(!valid(rows[i]))return false;
    const step=left?-1:1;
    let next=rows[i+step],base=active.start;
    if(!next){
      const part=items?active.block.listPart:active.block.quotePart;
      if(!(left?(items?part?.previous:part?.before):part?.after))return false;
      const b=state.large||state.dense?flow.adjacent(active.block,left):blocks[blocks.indexOf(active.block)+step];
      if(!(items?b?.listPart:b?.quotePart))return false;
      const other=macBlocks.describe(state.text.slice(b.start,b.end),b);
      if(other?.tag!==plan.tag)return false;
      base=b.start;next=macBlocks.visible(other).at(left?-1:0);
    }
    if(!valid(next))return false;
    const pos=base+(left?next.end:next.body),here=active.start+at;
    // Both endpoints belong to parsed visible rows. Their prefixes can
    // contain tasks, nested quotes or a heading. Check only the separator
    // before the destination row. Never swallow an unparsed physical line.
    const from=Math.min(pos,here),to=left?active.start+rows[i].start:base+next.start;
    const gap=state.text.slice(from,to);
    if(items?!/^\n{1,2}$/.test(gap)&&!(left?rows[i]:next).compact:
       !/^\n(?:(?:> )*> ?\n)*$/.test(gap))return false;
    return select(event,anchor,pos);
  }
  const supports=block=>block?.kind==='quote'||block?.kind==='list';
  function continues(block,other,up){
    if(block.quotePart)return !!(other?.quotePart&&(up?block.quotePart.before:block.quotePart.after));
    return !!(other?.listPart&&(up?block.listPart?.previous:block.listPart?.after));
  }
  // Reuse the ordinary vertical arrow's measured column, including soft
  // wraps. Temporarily project the moving endpoint as a caret. No native
  // input or history record is created during this synchronous measurement.
  function vertical(event,move){
    const {block,field:f,start}=active;
    if(!supports(block)||!event.cancelable||active.inlineEquation||streamSelection.current||
       f.value!==state.text.slice(start,active.end))return false;
    const plan=macBlocks.describe(f.value,block);
    if(!plan||!list(plan)&&(plan.tag!=='blockquote'||plan.alert||plan.rows.some(r=>r.list||r.heading||r.depth!==1)))return false;
    return endpoint(plan,move);
  }
  // Command+Shift selects the painted line, not the raw textarea line.
  // Search only text runs touching the caret. A built-up equation or a
  // single displayed emoji must be selected at its complete source edges.
  function line(event,info,left){
    if(!info||!event.cancelable||active.inlineEquation||info.plan.draft)return false;
    return endpoint(info.plan,(anchor,at,row)=>{
      const box=projectedCaretBox(active.field);
      if(!box?.height||row.draft)return false;
      const sheet=active.node.querySelector('.inline-sheet');
      if(!sheet?.querySelector('.inline-caret'))return false;
      const limit=left?row.body:row.end;
      const center=box.top+box.height/2;
      const here=r=>r.height&&r.top<=center&&r.bottom>=center;
      const range=document.createRange();
      const runs=localInline.arrowRuns(sheet,left,limit);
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
      return select(event,anchor,active.start+pos);
    });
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
  return {extend,select,vertical,supports,continues,line};
})();
