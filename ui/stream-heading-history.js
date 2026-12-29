// Formatting can change markers outside the selection and leave
// untouched pages in its middle. The native save already verified *all*
// patches. Here prove which points still address the same text after it
// moved to new page boundaries. Never search the whole document.
function mappedFormatSelection(action,changes){
  function runs(list){
    const result=[];
    for(const c of list){
      let run=result.at(-1);
      if(!run||run.first+run.before.length!==c.page){
        run={first:c.page,before:[],after:[]};
        result.push(run);
      }
      run.before.push(pagePlain(c.before,c.page));
      run.after.push(pagePlain(c.after,c.page));
    }
    for(const run of result){
      const before=run.before.join(''),after=run.after.join('');
      let first=0,tail=0;
      const shorter=Math.min(before.length,after.length);
      while(first<shorter&&before[first]===after[first])first++;
      while(first+tail<shorter&&before.at(-tail-1)===after.at(-tail-1))tail++;
      run.start=first;
      run.text={before,after};
      run.tail=tail;
    }
    return result;
  }
  const old=runs(action.changes),next=runs(changes);
  if(old.length!==next.length)return;
  const sides=['before','after'];
  for(const [i,a] of old.entries()){
    const b=next[i];
    // The first differing character is the anchor. Check both sides of
    // the transformation and all overlapping padding, not a short prefix.
    const left=Math.min(a.start,b.start),right=Math.min(a.tail,b.tail);
    if(a.text.before===a.text.after||b.text.before===b.text.after)return;
    for(const side of sides){
      const x=a.text[side],y=b.text[side];
      const match=x.slice(a.start-left,x.length-a.tail+right);
      if(!match||match!==y.slice(b.start-left,y.length-b.tail+right))return;
      if(x.indexOf(match)!==x.lastIndexOf(match)||y.indexOf(match)!==y.lastIndexOf(match))return;
    }
  }
  function point(p,side){
    const i=old.findIndex(r=>p.page>=r.first&&p.page<r.first+r[side].length);
    if(i<0)return;
    const a=old[i],b=next[i],page=p.page-a.first;
    const valid=(s,n)=>Number.isSafeInteger(n)&&n>=0&&n<=s.length&&!/[\udc00-\udfff]/.test(s.charAt(n));
    if(!valid(a[side][page],p.offset))return;
    let at=b.start-a.start+p.offset;
    for(let j=0;j<page;j++)at+=a[side][j].length;
    for(const [j,s] of b[side].entries()){
      if(at<=s.length)return valid(s,at)?{page:b.first+j,offset:at}:undefined;
      at-=s.length;
    }
  }
  const result={formatted:true};
  for(const side of sides){
    const span=action.selection[side];
    const start=point(span.start,side),end=point(span.end,side);
    if(!start||!end||streamSpan.compare(start,end)>0||
       span.remote&&!streamSpan.compare(start,end))return;
    result[side]={...span,start,end};
  }
  return result;
}
