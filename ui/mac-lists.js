// Bound the live layout without reparsing Markdown out of context. A section
// always starts at a top-level item, never inside a child or continuation.
const macLists=(()=>{
  const marker=/^([-*+]|\d{1,9}[.)]) /gm;
  // The scanner stops before this page. Complete a cut marker using only
  // the live first line, which can differ from the saved file.
  function priorOrder(text,meta){
    const order=macListStarts.continued(meta?.listOrder);
    if(!meta?.continued)return order;
    if(!meta.listPrefix)return;
    const match=/^(\d{1,9})([.)]) /.exec(meta.listPrefix+text.slice(0,11));
    if(!match)return;
    const delimiter=match[2];
    if(order?.delimiter===delimiter)return {delimiter,next:1+order.next};
    return macListStarts.continued({delimiter,next:1+Number(match[1]),origin:[meta.linePage,meta.lineInPage]});
  }
  // Rust groups physical lines into small independent render requests.
  // Count siblings once, outside the mount/scroll path, without modifying
  // the cached ranges. Only carry ordinals through verified flat rows.
  function prepare(ranges,text,meta,lastPage=true){
    const first=meta?.continued?text.indexOf('\n')+1:0;
    const prior=priorOrder(text,meta);
    const lead=/([-*+]|\d{1,9}[.)]) /y;
    let last;
    const result=ranges.map(r=>{
      if(!r.partial||r.kind!=='list'||r.start&&text[r.start-1]!=='\n'||
         r.end<r.blockEnd&&text[r.end-1]!=='\n')return r;
      let stop=r.end;
      while(stop>r.start&&text[stop-1]==='\n')stop--;
      let mark,number,count=0,final,task;
      for(let at=r.start;at<stop;){
        lead.lastIndex=at;
        const head=lead.exec(text)?.[1];
        if(!head||mark&&head.at(-1)!==mark)return r;
        if(!count){
          mark=head.at(-1);
          number=head.length===1?null:parseInt(head,10);
          task=/^\[[ xX]\] /.test(text.slice(lead.lastIndex,lead.lastIndex+4));
        }
        final=at;count++;
        const next=text.indexOf('\n',at);
        if(next<0)break;
        at=next+1;
      }
      if(!count)return r;
      const linked=last?.end===r.start&&last.block===r.blockStart&&mark===last.mark;
      if(linked){
        last.list.after=true;last.list.task=task;
        if(number!=null)number=last.next;
      }else if(r.start===first&&mark===prior?.delimiter)number=prior.next;
      if(number!=null&&!linked)number=macListStarts.number(r.start)??number;
      const list={number,length:stop-r.start,previous:linked?r.start-last.final:0,
        open:!lastPage&&r.blockEnd===text.length,following:0};
      last={list,block:r.blockStart,end:r.end,final,mark,next:number+count};
      return {...r,list};
    });
    // These lengths only describe proven consecutive rows. Never infer a
    // sibling in a neighbouring paragraph, fence or unscanned disk page.
    for(let i=result.length-2;i>=0;i--){
      const r=result[i],next=result[i+1];
      if(r.list?.after)r.list.following=next.start-r.start-r.list.length+next.list.length+next.list.following;
    }
    return result;
  }
  // Only accept the canonical list wrappers emitted by the renderer. Keep
  // each complete subtree, including its resolved references and formulas.
  function rendered(html,tag){
    const tail='</'+tag+'>\n';
    if(!html.endsWith(tail))return;
    const body=html.slice(0,-tail.length);
    const open=tag==='ul'?/^<ul>\n/:/^<ol(?: start="\d+")?>\n/;
    const head=open.exec(body);
    if(!head||/<(?:table|blockquote|pre|h[1-6])\b/.test(body))return;
    const items=[];
    let depth=0,from=head[0].length;
    for(const m of body.matchAll(/<li>|<\/li>\n/g)){
      if(m[0]==='<li>'){
        if(!depth&&m.index!==from)return;
        depth++;
      }else if(--depth===0){
        const stop=m.index+m[0].length;
        items.push(body.slice(from,stop));from=stop;
      }else if(depth<0)return;
    }
    if(!depth&&from===body.length)return items;
  }
  function sections(block,run,selection){
    const origin=macListStarts.number(block.start);
    if(origin!=null)block.listStart=origin;
    const context=run?.list&&run.start===block.start&&run.list.length===block.end-block.start?run.list:null;
    if(!context&&block.end-block.start<128*3)return [block];
    const text=state.text.slice(block.start,block.end);
    if(!context&&text.length<=8192&&text.split('\n',129).length<=128)return [block];
    const rows=Array.from(text.matchAll(marker));
    const head=rows[0]?.[1];
    if(!head||rows[0].index!==0||rows.some(m=>m[1].at(-1)!==head.at(-1)))return [block];
    const tag=head.length===1?'ul':'ol';
    const items=rendered(block.html,tag);
    if(items?.length!==rows.length)return [block];
    // Keep both endpoints in one real list field. If a cut would fall
    // inside the selection, end the preceding section just before the
    // first selected item. Unselected sibling rows retain their own HTML.
    let first=-1,last=-1;
    if(selection&&selection.pos<selection.end&&block.start<=selection.pos&&selection.end<=block.end){
      first=rows.findLastIndex(m=>m.index<=selection.pos-block.start);
      last=rows.findLastIndex(m=>m.index<=selection.end-block.start);
    }
    const result=[];
    for(let begin=0;begin<rows.length;){
      const from=rows[begin].index;
      let limit=begin+1;
      while(limit<rows.length&&limit-begin<64&&(rows[limit+1]?.index??text.length)-from<=4096)limit++;
      if(begin<=first&&first<limit&&limit<=last){
        if(begin<first)limit=first;
        else if((rows[last+1]?.index??text.length)-from<=8192)limit=last+1;
      }
      const next=rows[limit]?.index??text.length;
      let stop=next;
      while(stop>from&&text[stop-1]==='\n')stop--;
      const source=text.slice(from,stop);
      // A lazy continuation or an apparent marker inside another block
      // must not acquire the wrong parent just to enable live editing.
      const plan=macBlocks.describe(source,block);
      if(!plan||plan.tag!==tag||plan.rows.filter(r=>!r.level&&!r.continuation).length!==limit-begin)return [block];
      const number=tag==='ol'?(origin??context?.number??parseInt(head,10))+begin:null;
      const opening=number==null?'<ul>\n':'<ol start="'+number+'">\n';
      const after=limit<rows.length||context?.after;
      const task=i=>/^<li>(?:\n<p>)?<input /.test(items[i]);
      const fromRoot=from+(context?run.start-run.blockStart:0);
      const part={number,fromRoot,after,taskGap:after&&task(limit-1)&&(limit<rows.length?task(limit):context.task),
        loose:next-stop>1,previous:begin?from-rows[begin-1].index:context?.previous??0,
        remaining:text.length-stop,following:context?.following??0,open:context?.open};
      result.push({...block,start:block.start+from,end:block.start+stop,listPart:part,listStart:number,
        html:opening+items.slice(begin,limit).join('')+'</'+tag+'>\n'});
      begin=limit;
    }
    return result;
  }
  function decorate(node,block){
    const part=block.listPart;
    if(part.after&&!part.loose)node.classList.add(part.taskGap?'mac-list-tasks':'mac-list-more');
  }
  function commandEnd(part,op,at,end){
    if(op==='edit')return end;
    const here=end+part.remaining,limit=here+part.following;
    if(!part.following&&!part.open)return here;
    const next=pos=>{
      const lf=state.text.indexOf('\n',pos+1);
      return lf<0?limit:Math.min(lf,limit);
    };
    // An unobserved suffix cannot safely be renumbered. Preserve the
    // original markers outside the join/split until the sequence is known.
    if(part.open&&part.number!=null&&(op==='macListBreak'||op==='macListDelete'||op==='macListPaste')){
      const edge=next(at-1);
      return op==='macListDelete'&&edge<limit?next(edge):edge;
    }
    if(!part.following)return here;
    let stop=next(here);
    if(part.number==null||op==='macListBackspace')return stop;
    // Stop early on the common repeated "1." shorthand. Only explicitly
    // consecutive ordinals can require a change farther down the list.
    const number=pos=>Number.parseInt(state.text.slice(pos+1,pos+10),10);
    let last=number(here);
    while(stop<limit&&number(stop)===last+1){
      last++;stop=next(stop);
    }
    return stop;
  }
  // A display boundary is not a command boundary. Look back one full item
  // for its indent, and let Rust stop numbering at the first real restart.
  // Distances from the field edges survive ordinary typing in this section.
  function change(event,op,action='',value=listEditMode()){
    const {block,start,end,field}=active,part=block.listPart;
    if(!part&&op!=='macListPaste'||field.value!==state.text.slice(start,end))return false;
    const a=start+field.selectionStart,b=start+field.selectionEnd;
    const from=start-(part?.previous??0);
    const to=part?commandEnd(part,op,a,end):end;
    const text=state.text.slice(from,to),direction=field.selectionDirection;
    const edit=call({op,action,text,start:a-from,end:b-from,value});
    if(!edit)return false;
    event?.preventDefault();
    if(text===edit.text)return true;
    const left=from+edit.start,right=from+edit.end;
    editCommands.record([a,b,direction],[left,right,direction],()=>replaceRange(from,to,edit.text));
    draw(left,right);
    if(left!==right)active?.field?.setSelectionRange(left-active.start,right-active.start,direction);
    return true;
  }
  return {prepare,sections,decorate,change};
})();
