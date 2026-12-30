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
    const valid=row=>items?row?.level!=null:row?.depth===1&&!row.heading&&!row.list;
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
    const gap=state.text.slice(Math.min(pos,here),Math.max(pos,here));
    // List prefixes (including indentation and task state) have already
    // been parsed. A compact child can share its parent's physical line.
    if(items?!/^\n{1,2}[^\n]*$/.test(gap)&&!(left?rows[i]:next).compact:
       !/^\n(?:> ?\n)?> $/.test(gap))return false;
    return select(event,anchor,pos);
  }
  return {extend,select};
})();
