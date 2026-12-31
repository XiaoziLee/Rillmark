// Each operation contains only the changed source ranges. Entries may span
// several disk reads, and do not require those pages to remain in the cache.
const pageHistory=(()=>{
  const undo=[],redo=[];
  let units=0;
  const cost=t=>t.changes.reduce((n,c)=>n+c.before.length+c.after.length,0);
  const savedBytes=2*1024*1024,encoder=new TextEncoder();
  function saveCost(changes,budget=savedBytes){
    if(changes.length>32)return Infinity;
    let bytes=0;
    for(const {before,after} of changes){
      if(bytes+before.length+after.length>budget)return Infinity;
      bytes+=encoder.encode(before).length+encoder.encode(after).length;
      if(bytes>budget)return Infinity;
    }
    return bytes;
  }
  function exceedsSave(changes){
    return saveCost(changes)>savedBytes;
  }
  pageReset.push(()=>{undo.length=redo.length=0;units=0});
  function typedRun(last,t){
    const a=last.selection?.after,b=t.selection?.before;
    return a&&b&&a.cell?.col===b.cell?.col&&
      (a.cell||a.end.page===b.end.page&&a.end.offset===b.end.offset)&&
      a.start.page===b.start.page&&a.start.offset===b.start.offset&&
      last.changes.length===t.changes.length&&last.changes.every((c,i)=>{
        const next=t.changes[i];
        return c.page===next.page&&c.original===next.original&&c.after===next.before;
      });
  }
  function record(t){
    if(!t)return;
    t.selection??=editCommands.history();
    const last=undo.at(-1),now=performance.now();
    for(const change of redo)units-=cost(change);
    redo.length=0;
    const same=t.typing&&last?.typing===t.typing&&now-last.time<650;
    const text=same&&t.typing===true&&!last.removed&&!t.removed&&
      last.to.page===t.from.page&&last.to.offset===t.from.offset&&
      last.changes.length===1&&t.changes.length===1&&last.changes[0].page===t.changes[0].page&&
      last.changes[0].after===t.changes[0].before;
    if(text||same&&t.typing!==true&&typedRun(last,t)){
      units-=cost(last);
      for(const [i,c] of last.changes.entries())c.after=t.changes[i].after;
      if(last.selection)last.selection.after=t.selection?.after;
      last.to=t.to;last.time=now;last.added+=t.added;
      units+=cost(last);
    }else{
      t.time=now;undo.push(t);units+=cost(t);
    }
    while(undo.length>1&&units>8*1024*1024)units-=cost(undo.shift());
  }
  pageChanged.push(t=>{
    if(!t)return;
    record(t);
    macListStarts.pages(undo.at(-1),t.changes);
  });
  function checkpoint(){
    // Typing on opposite sides of a save is never a single undo unit, even
    // when the next character arrived within the usual coalescing interval.
    const last=undo.at(-1);
    if(last)last.typing=false;
  }
  // Walk outwards from the saved checkpoint, reserving room for recent
  // actions on either side. A gap in one stack doesn't break the other.
  function pendingHistory(job){
    // Only the native patches travel over IPC. Keep the matching editor
    // selection in this one live-save job, under the same history budget.
    if(job)job.spans={undo:[],redo:[]};
    const back=[],ahead=[];
    let bytes=savedBytes;
    function next(stack,out,forward){
      const t=stack.at(-1-out.length);
      if(!t||!t.changes.length)return false;
      const used=saveCost(t.changes,bytes);
      if(used>bytes)return false;
      const group=[];
      for(const {page,before,after} of t.changes){
        group.push(forward?{page,original:before,text:after}:{page,original:after,text:before});
      }
      if(job&&t.selection?.before&&(t.selection.before.remote||
          (t.changes.length===1||globalThis.__rillMac&&(t.selection.before.cell||t.listStarts))&&t.selection.after))
        job.spans[forward?'redo':'undo'][out.length]=t;
      bytes-=used;
      out.push(group);
      return true;
    }
    let older=true,newer=true;
    while((older||newer)&&back.length+ahead.length<12){
      older=older&&next(undo,back,false);
      newer=newer&&back.length+ahead.length<12&&next(redo,ahead,true);
    }
    // A single wide replacement can exceed both IPC budgets. Hold only
    // references to one existing transaction, and only if there is no
    // projected branch to displace. The host must certify the layout later.
    if(job?.snapshot&&!back.length&&!ahead.length){
      const forward=!undo.length;
      const action=(forward?redo:undo).at(-1);
      if(action?.changes.length&&action.changes.length<=256&&cost(action)<=8*1024*1024)
        job.wide={forward,action};
    }
    return {history:back,redo:ahead.length?ahead:undefined};
  }
  function restoreWide(job,live){
    if(!job.wide||live.stablePages!==true||live.history?.length||live.redo?.length)return;
    const {forward,action}=job.wide;
    if(forward&&(job.branched||live.patches.length))return;
    const pages=new Set(),changes=[];
    for(const {page,before,after,original,offset,next} of action.changes){
      const saved=job.snapshot.get(page);
      // Check the whole transaction before installing any part of it.
      // Even if boundaries stayed fixed, a reverted page absent from the
      // submitted patches has no verified new original.
      if(!saved||pages.has(page)||saved.original!==original||saved.offset!==offset||
         saved.next!==next||saved.text!==(forward?before:after))return;
      pages.add(page);
      changes.push({page,before,after,offset,next,original:saved.text});
    }
    const restored={...action,changes,typing:false};
    if(forward){redo.push(restored);units+=cost(restored)}
    else record(restored);
  }
  // Repeated characters give no unique diff. The native focus anchor
  // locates the old page start even if only its overflow changed on disk.
  // For a replacement the cursor may sit on the second page, so subtract
  // the preceding source units on the saved side. Keep the same outer
  // padding on both sides and verify both entire runs at this exact start.
  const consecutive=list=>list.every((c,i)=>c.page===list[0].page+i);
  const lines=(list,side)=>list.map(c=>pagePlain(c[side],c.page));
  function anchoredSpan(action,changes,anchor,forward){
    if(!anchor||!Number.isSafeInteger(anchor.offset)||anchor.offset<0)return;
    const {page,text,offset,from}=anchor;
    let source=action.changes;
    if(!consecutive(source)||!consecutive(changes))return;
    // After a second save the original diff may already be wholly on
    // the following page. Include the unchanged focus page on both sides
    // only when the preceding action supplied its exact source state.
    if(source[0].page===from+1&&anchor.source!=null)
      source=[{page:from,before:anchor.source,after:anchor.source},...source];
    if(changes[0].page===page+1){
      const same=anchor.current??text;
      changes=[{page,before:same,after:same,original:text},...changes];
    }
    const oldIndex=from-source[0].page,newIndex=page-changes[0].page;
    if(!source[oldIndex]||changes[newIndex]?.original!==text)return;
    const saved=forward?'before':'after';
    const length=(list,n)=>list.slice(0,n).reduce((sum,c)=>sum+pagePlain(c[saved],c.page).length,0);
    const base=length(changes,newIndex)+offset-length(source,oldIndex);
    if(base<0||offset>pagePlain(changes[newIndex][saved],page).length)return;
    function side(key){
      const span=action.selection[key];
      if(!span)return;
      const old=lines(source,key),parts=lines(changes,key);
      if(!parts.join('').startsWith(old.join(''),base))return;
      function point(p){
        const i=p.page-source[0].page;
        if(old[i]==null||!Number.isSafeInteger(p.offset)||p.offset<0||p.offset>old[i].length||
          /[\udc00-\udfff]/.test(old[i].charAt(p.offset)))return;
        let local=old.slice(0,i).reduce((sum,s)=>sum+s.length,base+p.offset);
        for(let i=0;i<parts.length;i++){
          if(local<parts[i].length||i===parts.length-1)return {page:changes[i].page,offset:local};
          local-=parts[i].length;
        }
      }
      const start=point(span.start),end=point(span.end);
      if(start&&end)return {...span,start,end};
    }
    const before=side('before'),after=side('after');
    if(before&&after)return {before,after,margins:action.selection.margins};
  }
  // A late edit invalidates the live caret anchor. A local Mac selection
  // can still be positioned relative to the saved action's two exact diff
  // boundaries. Require both overlaps in full, never search for a label.
  function localOverlap(action,changes){
    if(!globalThis.__rillMac||action.changes.length!==1||!consecutive(changes))return;
    const prior=action.changes[0];
    const old=[pagePlain(prior.before,prior.page),pagePlain(prior.after,prior.page)];
    const parts=[lines(changes,'before'),lines(changes,'after')];
    const now=parts.map(row=>row.join(''));
    function bounds([a,b]){
      const n=Math.min(a.length,b.length);
      let left=0,right=0;
      while(left<n&&a[left]===b[left])left++;
      while(left+right<n&&a.at(-1-right)===b.at(-1-right))right++;
      return {left,right};
    }
    const a=bounds(old),b=bounds(now);
    const left=Math.min(a.left,b.left),right=Math.min(a.right,b.right);
    if(!left||!right)return;
    const shift=b.left-a.left;
    const result={};
    for(const [i,side] of ['before','after'].entries()){
      const span=action.selection[side],min=a.left-left,max=old[i].length-a.right+right;
      if(!span||span.remote||span.start.offset>span.end.offset||
          old[i].slice(min,max)!==now[i].slice(b.left-left,now[i].length-b.right+right))return;
      function map(point){
        if(point.page!==prior.page||!Number.isSafeInteger(point.offset)||point.offset<min||
            point.offset>max||/[\udc00-\udfff]/.test(old[i].charAt(point.offset)))return;
        let offset=point.offset+shift;
        for(const [j,text] of parts[i].entries()){
          if(offset<text.length||j===parts[i].length-1)return {page:changes[j].page,offset};
          offset-=text.length;
        }
      }
      const start=map(span.start),end=map(span.end);
      if(!start||!end)return;
      result[side]={...span,start,end};
    }
    return result;
  }
  function projectedSpan(action,changes,anchor,forward){
    if(!action)return;
    if(action.selection.formatted)return mappedFormatSelection(action,changes);
    const mapped=anchoredSpan(action,changes,anchor,forward);
    if(mapped)return mapped;
    if(!action.selection.before.remote)return anchor?undefined:localOverlap(action,changes);
    const {start,end,direction}=action.selection.before,prior=action.changes;
    if(!consecutive(prior)||!consecutive(changes)||start.page<prior[0].page||end.page>prior.at(-1).page)return;
    const parts=lines(prior,'before');
    const local=p=>parts.slice(0,p.page-prior[0].page).reduce((n,s)=>n+s.length,p.offset);
    // Confirm the entire splice, including outer graphemes removed by
    // queued deletes. Undo reselects only the user's original range.
    const {left=0,right=0}=action.selection.margins??{};
    const old=parts.join(''),a=local(start)-left,b=local(end)+right;
    if(a<0||b<=a||b>old.length)return;
    const before=lines(changes,'before'),raw=before.join('');
    // A saved edit can merge several original pages, or move the entire
    // selection into the middle of a different page. Never guess a position
    // from a repeated substring, even when the selected text is unchanged.
    const selected=old.slice(a,b);
    const at=raw.indexOf(selected);
    if(at<0||raw.indexOf(selected,at+1)>=0)return;
    const previous=lines(prior,'after'),next=lines(changes,'after');
    const after=previous.join('');
    const replacement=after.slice(a,after.length-(old.length-b));
    if(old.slice(0,a)+replacement+old.slice(b)!==after||
      raw.slice(0,at)+replacement+raw.slice(at+selected.length)!==next.join(''))return;
    function point(offset,parts=before){
      for(let i=0;i<parts.length;i++){
        if(offset<=parts[i].length)return {page:changes[i].page,offset};
        offset-=parts[i].length;
      }
    }
    const result={before:{start:point(at+left),end:point(at+selected.length-right),direction,remote:true},
      margins:action.selection.margins};
    // The first changed page can end in the middle of the inserted text.
    // Reuse the confirmed caret within this splice instead of that page's
    // last differing character. Only a collapsed local caret is eligible.
    const caret=action.selection.after,from=caret?.start,to=caret?.end;
    if(from&&to&&!caret.remote&&from.page===to.page&&from.offset===to.offset){
      const i=from.page-prior[0].page;
      if(previous[i]!=null&&Number.isSafeInteger(from.offset)&&from.offset>=0&&
         from.offset<=previous[i].length&&!/[\udc00-\udfff]/.test(previous[i].charAt(from.offset))){
        const offset=previous.slice(0,i).reduce((n,s)=>n+s.length,from.offset)-a;
        if(offset>=0&&offset<=replacement.length){
          const target=point(at+offset,next);
          if(target)result.after={start:target,end:target,direction:'none'};
        }
      }
    }
    return result;
  }
  // An edit made during a save sits immediately above the checkpoint.
  // Both generations must show the same intervening bytes on every
  // shared page before the earlier edit may use the verified row start.
  function adjoining(older,newer){
    let shared=false;
    for(const part of older.changes){
      const next=newer.changes.find(c=>c.page===part.page);
      if(!next)continue;
      if(part.after!==next.before)return false;
      shared=true;
    }
    return shared;
  }
  // A cell edit never changes the position of its physical row start.
  // That start can be on the unchanged page BEFORE the first diff, so
  // only borrow it after the parser has found the exact saved row again.
  function followCell(entry,action,forward=false,prior){
    const span=action?.selection;
    if(!globalThis.__rillMac||!span?.before?.cell||!span.after?.cell||entry.selection&&!prior)return;
    return (saved,current,late)=>{
      if(saved.wholeRow!=null||!current||current.source!==saved.source||
         current.col!==saved.col||current.value!==saved.value)return;
      if(late){
        if(forward||undo.at(-1)!==late.entry||undo.at(-2)!==entry||
           span.after.cell.length!==late.action.selection.before.cell.length||
           !adjoining(action,late.action)||!adjoining(entry,late.entry))return;
      }else if((forward?redo:undo).at(-1)!==entry||
          span[forward?'before':'after'].cell.length!==saved.value.length)return;
      const same=p=>p?.page===saved.point.page&&p.offset===saved.point.offset;
      const point=current.point;
      if(!Number.isSafeInteger(point?.page)||!Number.isSafeInteger(point.offset)||point.offset<0||
          point.page<0||point.page>entry.from.page||
          point.page===entry.from.page&&point.offset>entry.from.offset)return;
      for(const part of [span.before,span.after]){
        if(part.remote||part.cell.col!==saved.col||!same(part.start)||!same(part.end))return;
      }
      const atRow=part=>({...part,start:point,end:point});
      entry.selection??={before:atRow(span.before),after:atRow(span.after)};
      prior?.(saved,current,{entry,action});
    };
  }
  function restoreHistory(history,forward=false,spans,anchor){
    if(!history?.length)return;
    // Every projected state is relative to the *same* saved file. Difference
    // adjacent states before recording so that one Undo restores one action.
    let newer=new Map();
    const stack=[];
    let follow;
    for(const [index,prior] of history.entries()){
      // Earlier edits on other pages may shift this start. Never reuse the
      // anchor across a gap, even if all the surrounding text is identical.
      const action=spans?.[index],here=anchor;
      const older=new Map(prior.map(p=>[p.page,p]));
      const changes=[];
      for(const page of new Set([...older.keys(),...newer.keys()])){
        const left=older.get(page),right=newer.get(page),base=left??right;
        if(left&&right&&(left.original!==right.original||left.offset!==right.offset||left.next!==right.next))
          return;
        const {offset,next,original}=base;
        const before=(forward?right:left)?.text??original,after=(forward?left:right)?.text??original;
        if(before!==after)changes.push({page,offset,next,original,before,after});
      }
      if(anchor){
        const c=action?.changes[0],entry=older.get(anchor.page);
        // A projected list edit can spill into consecutive pages.
        // Preserve the first page's anchor only while no earlier page
        // changes. anchoredSpan verifies both entire source spans again.
        const run=action?.listStarts&&consecutive(action.changes);
        if(!c||action.changes.length!==1&&!run||c.page!==anchor.from||
          entry&&entry.original!==anchor.text||changes.some(part=>part.page<anchor.page))anchor=null;
        else anchor={...anchor,source:forward?c.after:c.before,current:entry?.text??anchor.text};
      }
      newer=older;
      if(!changes.length)continue;
      const first=changes.sort((a,b)=>a.page-b.page)[0];
      const left=pagePlain(first.before,first.page),right=pagePlain(first.after,first.page);
      let start=0,tail=0;
      const limit=Math.min(left.length,right.length);
      while(start<limit&&left[start]===right[start])start++;
      if(start&&/[\udc00-\udfff]/.test(left[start]??right[start]))start--;
      while(start+tail<limit&&left.at(-1-tail)===right.at(-1-tail))tail++;
      if(tail&&/[\udc00-\udfff]/.test(right.at(-tail)))tail--;
      stack.push({changes,from:{page:first.page,offset:start},
        to:{page:first.page,offset:right.length-tail},typing:false,
        selection:projectedSpan(action,changes,here,forward)});
      macListStarts.project(action,stack.at(-1));
      if(index===0)follow=followCell(stack.at(-1),action,forward);
    }
    for(const action of stack.reverse()){
      if(forward){redo.push(action);units+=cost(action)}
      else record(action);
    }
    return follow;
  }
  // The native delta can group several keystrokes. Only reuse an action
  // when both complete source states match the entire outstanding delta.
  function lateEdit(patches){
    if(!globalThis.__rillMac||!patches.length)return;
    const action=undo.at(-1),span=action?.selection;
    if(action?.changes.length!==patches.length||!span?.before||!span.after||
       span.after.remote||span.formatted||(!span.before.remote&&patches.length!==1))return;
    // A drag can cross disk pages. All pages must belong to this one
    // replacement, including both sides of every former page boundary.
    if(action.changes.every(({page,before,after},i)=>page===patches[i].page&&
      before===patches[i].original&&after===patches[i].text))return action;
  }
  function rebase(patches,page,pos,end,direction,remote,late,prior){
    if(!patches.length)return;
    // Edits made during copying form a separate transaction above the
    // saved checkpoint, including pages outside the current viewport.
    const changes=patches.map(p=>({...p,before:p.original,after:p.text}));
    const first=changes.find(c=>c.page===page)??changes[0];
    const left=pagePlain(first.before,first.page),right=pagePlain(first.after,first.page);
    let offset=0;
    while(offset<Math.min(left.length,right.length)&&left[offset]===right[offset])offset++;
    if(offset&&/[\udc00-\udfff]/.test(left.charAt(offset)))offset--;
    const from={page:first.page,offset};
    const to=pos==null?from:flow.store.point(pos);
    // The first differing character is the destination of Backspace,
    // but undo needs the original caret on the other side of that glyph.
    const mapped=late&&!remote?projectedSpan(late,changes,null,false):undefined;
    const selection=mapped??(remote?{after:remote}:pos==null?undefined:{after:{start:to,end:flow.store.point(end),direction}});
    const entry={changes,from,to,selection,typing:false};
    macListStarts.project(late,entry);
    record(entry);
    return followCell(entry,late,false,prior);
  }
  async function move(backwards){
    // Native menu commands and beforeinput can target the paper or body
    // instead of the selection field. Never pop an older operation here.
    if(streamInput.pending){
      if(!composing){
        if(backwards)streamInput.cancel();
        else streamInput.hold();
      }
      return;
    }
    const [from,to]=backwards?[undo,redo]:[redo,undo];
    const target=from.at(-1);
    if(!target||pageBusy||state.readOnly||composing)return;
    const expected=backwards?'after':'before';
    if(target.changes.some(c=>(pageEdits.get(c.page)?.text??c.original)!==c[expected])){
      notify('原文已发生变化，不能应用这次撤销');return;
    }
    target.typing=false;
    to.push(from.pop());
    if(backwards)checkpoint();
    const reader=flow.replayWindow();
    restoreEdits(pageEdits,target.changes,backwards?'before':'after');
    macListStarts.replay(target,backwards);
    // Null keeps history replay out of the recorder. The affected pages
    // still tell the context index which earlier checkpoints remain valid.
    status();pageChanged.forEach(fn=>fn(null,target));
    const span=target.selection?.[backwards?'before':'after'];
    if(span?.remote){
      await streamSelection.restore(span);
    }else if(span){
      if(await flow.jump(span.start,span.end,true,undefined,{replay:true,reader,historyCell:span.cell,macEdge:span.macEdge}))
        editCommands.orient(span.direction);
    }else await flow.jump(backwards?target.from:target.to,undefined,true,undefined,{replay:true,reader});
  }
  hooks.key.push((e,key,mod)=>{
    if(!state.large||!mod||e.altKey||e.target.closest('dialog,input')&&!e.target.matches('.table-fragment .grid-editor :is(input,textarea.mac-grid-lines)')&&
       !macGridHistory.owns(e.target)||
      !['y','z'].includes(key))return false;
    e.preventDefault();move(key==='z'&&!e.shiftKey);return true;
  });
  paper.addEventListener('beforeinput',e=>{
    if(!state.large||!['historyUndo','historyRedo'].includes(e.inputType))return;
    e.preventDefault();move(e.inputType==='historyUndo');
  });
  return {checkpoint,rebase,lateEdit,pendingHistory,restoreHistory,restoreWide,exceedsSave};
})();
