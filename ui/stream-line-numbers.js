// The flow scanner already tracks physical line numbers across UTF-8
// storage boundaries. Use it only when scrolling pauses. A delayed scan
// cannot attach to a newer document or to another editing window.
const streamLineNumbers=(()=>{
  let cached,pending,job,rows;
  function reset(){
    clearTimeout(job);job=null;
    cached=pending=rows=null;
  }
  function context(store,head,schedule){
    if(pending&&(pending.store!==store||pending.head!==head)){clearTimeout(job);pending=null}
    if(!head)return {line:1,continued:false};
    if(cached?.store===store&&cached.head===head)return cached.value;
    const value=flow.cachedContext(head);
    if(value){cached={store,head,value};return value}
    if(pending?.store===store&&pending.head===head)return;
    clearTimeout(job);
    const ticket=pending={store,head};
    const current=()=>ticket===pending&&state.large&&state.raw&&flow.store===store&&store.pieces[0]?.page===head;
    job=setTimeout(async()=>{
      if(!current()){if(ticket===pending)pending=null;return}
      if(pageBusy||switching||composing||flow.reading){pending=null;return}
      try{
        const result=await flow.readContext(head);
        if(!current()){if(ticket===pending)pending=null;return}
        if(result?.page===head){
          cached={store,head,value:result};
          pending=null;schedule();
        }else pending=null;
      }catch{
        // Missing context must never cause guessed line numbers. Retry
        // after user interaction instead of polling a failing disk.
        if(current())pending=null;
      }
    },110);
  }
  function render(target,view,schedule,helpers){
    const store=flow.store;
    if(!store?.pieces.length)return;
    const first=store.pieces[0].page,last=store.pieces.at(-1).page;
    const base=context(store,first,schedule);
    if(!base||!Number.isSafeInteger(base.line)||base.line<1)return;
    const {starts,lowerBound,measure,label}=helpers;
    if(rows?.text!==state.text)rows={text:state.text,lines:starts(state.text)};
    const lines=rows.lines;
    const skip=Number(base.continued);
    for(const block of blocks){
      if(!block.node?.isConnected)continue;
      const field=block.node===active?.node?active.field:null;
      const el=field??block.node;
      const r=el.getBoundingClientRect();
      if(r.top>=view.bottom||r.bottom<=view.top)continue;
      const style=getComputedStyle(el),height=parseFloat(style.lineHeight);
      const start=Math.max(skip,lowerBound(lines.length,i=>lines[i]<block.start));
      const includeEnd=block.end===state.text.length&&last===store.total-1;
      const stop=lowerBound(lines.length,i=>lines[i]<block.end+Number(includeEnd));
      if(start>=stop||!height)continue;
      const cursor=field?block.start+(field.selectionDirection==='backward'?field.selectionStart:field.selectionEnd):-1;
      const selected=cursor<0?-1:lowerBound(lines.length,i=>lines[i]<=cursor)-1;
      let top;
      if(field){
        const {y}=measure(field,field.value,style,height);
        const partial=Number(lines[start]!==block.start);
        top=i=>r.top-field.scrollTop+y(i-start+partial);
      }else{
        const node=el.firstChild;
        if(!node||node.nodeType!==Node.TEXT_NODE)continue;
        const range=document.createRange();
        const at=pos=>{
          if(pos>=node.length)return r.bottom;
          range.setStart(node,pos);
          range.setEnd(node,pos+1);
          return range.getBoundingClientRect().top;
        };
        const origin=at(0);
        top=i=>r.top+at(lines[i]-block.start)-origin;
      }
      const begin=start+lowerBound(stop-start,i=>top(i+start)+height<=view.top);
      const cap=Math.min(stop,begin+Math.ceil(view.height/height)+3);
      for(let i=begin;i<cap;i++){
        const y=top(i);
        if(y>=view.bottom)break;
        if(y+height/2<view.top||y+height/2>=view.bottom)continue;
        label(target,base.line+i,y-view.top,height,i===selected);
      }
    }
  }
  hooks.start.push(()=>{
    pageReset.push(reset);
    pageChanged.push((edit,replay)=>{
      const changes=(edit??replay)?.changes;
      if(!changes||changes.some(change=>change.page<Math.max(cached?.head??0,pending?.head??0)))reset();
    });
  });
  return {render,reset};
})();
