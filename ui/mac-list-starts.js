// Removing the first item keeps the visible origin of an ordered list.
// The next item's literal digits still belong to the document. Keep this
// small piece of presentation state beside history, never in saved text.
const macListStarts=(()=>{
  let starts=[],pending;
  resetHooks.push(()=>{starts=[]});
  const point=pos=>state.large?flow.store.point(pos):{page:0,offset:pos};
  function number(at){
    if(!starts.length)return;
    const {page,offset}=point(at);
    return starts.find(s=>s.page===page&&s.offset===offset&&state.text.startsWith(s.token,at))?.number;
  }
  function rowAt(text,offset){
    let row=0;
    for(let i=text.indexOf('\n');i>=0&&i<offset;i=text.indexOf('\n',i+1))row++;
    return row;
  }
  function continued(order){
    if(!order?.origin||!starts.length||!state.large)return order;
    const [page,row]=order.origin;
    const start=starts.find(s=>s.page===page&&s.row===row&&s.token.endsWith(order.delimiter+' '));
    return start?{...order,next:order.next+start.number-parseInt(start.token,10)}:order;
  }
  function pull(block,list,text){
    if(!list||!['ol','ul'].includes(list.tag)||block.listPart?.previous||list.rows[0].level||
       list.rows.length===1&&block.listPart?.after)return;
    const value=call({op:'macListTakeFirst',text});
    if(value==null)return;
    const [first,next]=list.rows;
    const origin=number(block.start)??first.number;
    const order=next?.number!=null&&origin!=null&&next.mark===first.mark&&origin!==next.number?
      {number:origin,gap:next.start-first.end,token:text.slice(next.start,next.start+next.width)}:null;
    return {value,end:block.start+first.end,order};
  }
  function replace(start,end,value,order){
    const previous=pending;
    pending=order&&{...order,at:start+value.length+order.gap};
    try{return lineEndings.join(()=>replaceRange(start,end,value))}
    finally{pending=previous}
  }
  // A rendered section can start well after the first sibling. Only
  // commit the new sequence if the full source is in this editing window.
  function split(event){
    if(!starts.length)return false;
    const {block,start,end,field}=active,part=block.listPart;
    const from=start-(part?.fromRoot??0);
    const base=number(from);
    if(base==null||part?.open||field.value!==state.text.slice(start,end))return false;
    const stop=end+(part?.remaining??0)+(part?.following??0);
    if(stop-from>65536)return false;
    const a=start+field.selectionStart,b=start+field.selectionEnd;
    const edit=call({op:'macListBreakAtOrigin',text:state.text.slice(from,stop),base,start:a-from,end:b-from});
    if(!edit)return false;
    event.preventDefault();
    const pos=from+edit.start;
    editCommands.record([a,b,field.selectionDirection],[pos,pos,'none'],()=>replaceRange(from,stop,edit.text));
    draw(pos);
    return true;
  }
  function shift(s,at,cut,add){
    if(s.offset+s.token.length<=at)return s;
    if(s.offset<at+cut||s.offset<at)return null;
    return {...s,offset:s.offset+add-cut};
  }
  function change(entry,map){
    if(!starts.length&&!pending)return;
    const before=starts;
    starts=starts.map(map).filter(Boolean);
    if(pending){
      const {at,number,token}=pending;
      const {page,offset}=point(at);
      starts=starts.filter(s=>s.page!==page||s.offset!==offset);
      const row=state.large?rowAt(flow.store.pieces.find(p=>p.page===page).plain,offset):undefined;
      starts.push({page,offset,number,token,row});
    }
    // Coalesced keystrokes have one pre-edit state and one final state.
    entry.listStarts={before:entry.listStarts?.before??before,after:starts};
  }
  function splice(entry,at,cut,add){
    change(entry,s=>shift(s,at,cut,add));
  }
  function pages(entry,changes){
    if(!starts.length&&!pending)return;
    const spans=new Map();
    change(entry,s=>{
      const page=s.page,c=changes.find(item=>item.page===page);
      if(!c)return s;
      if(!spans.has(page)){
        const old=pagePlain(c.before,page),next=pagePlain(c.after,page);
        let a=0,b=0;
        const n=Math.min(old.length,next.length);
        while(a<n&&old[a]===next[a])a++;
        while(b<n-a&&old.at(-b-1)===next.at(-b-1))b++;
        spans.set(page,{at:a,cut:old.length-a-b,add:next.length-a-b,next});
      }
      const {at,cut,add,next}=spans.get(page);
      const moved=shift(s,at,cut,add);
      if(moved&&moved!==s)moved.row=rowAt(next,moved.offset);
      return moved;
    });
  }
  function replay(entry,backwards){
    if(entry.listStarts)starts=entry.listStarts[backwards?'before':'after'];
  }
  hooks.mount.push((node,b)=>{
    if(b.listStart!=null){
      const list=node.querySelector(':scope > ol');
      if(list)list.start=b.listStart;
    }
  });
  return {number,continued,pull,replace,split,splice,pages,replay};
})();
