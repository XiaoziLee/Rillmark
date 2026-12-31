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
      starts.push({page,offset,number,token});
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
        spans.set(page,[a,old.length-a-b,next.length-a-b]);
      }
      return shift(s,...spans.get(page));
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
  return {number,pull,replace,splice,pages,replay};
})();
