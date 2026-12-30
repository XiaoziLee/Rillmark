// Compress only distant, unread regions. Near the viewport every measured
// CSS pixel corresponds to an actual pixel on the scroll track.
function flowLayout(total,first,count,runs,average,screen){
  const head=46,foot=Math.max(160,screen*.28);
  const height=runs.reduce((sum,r)=>sum+r.height,0);
  const outside=total-count;
  const step=outside?Math.min(average,Math.max(0,7600000-height)/outside):0;
  const base=head+first*step;
  let y=base;
  for(const r of runs){r.y=y;y+=r.height}
  const after=first+count;
  const end=y,extent=end+step*(total-after)+foot;
  function locate(y){
    if(y<base&&first>0)return Math.max(0,(y-head)/step);
    if(y>=end&&after<total)return Math.min(total,after+(y-end)/step);
    return null;
  }
  function at(y){
    let lo=0,hi=runs.length-1;
    while(lo<hi){
      const mid=(lo+hi)>>1;
      if(runs[mid].y+runs[mid].height>y)hi=mid;
      else lo=mid+1;
    }
    return runs[lo];
  }
  return {at,base,end,extent,locate};
}
function estimateRun(r,columns,lineHeight,raw){
  const wrap=(r.end-r.start-(r.imageUnits||0))/columns;
  const sourceLines=raw||['code','table','list','quote'].includes(r.kind);
  return Math.ceil(lineHeight*Math.max(1,wrap+(sourceLines?r.lines*.83:r.blocks*1.5)));
}
// Runs use absolute UTF-16 offsets, as do table headers and fence openers.
// The editor shifts mounted section extents separately. Their row and
// literal offsets are relative to those sections and must stay unchanged.
function shiftFlowRuns(runs,owner,delta){
  if(!delta)return;
  const {blockStart,blockEnd}=owner;
  let following=false;
  for(const run of runs){
    const same=owner.partial&&run.partial&&run.blockStart===blockStart&&run.blockEnd===blockEnd;
    if(same)run.blockEnd+=delta;
    if(run===owner){
      run.end+=delta;
      following=true;
    }else if(following){
      run.start+=delta;run.end+=delta;
      if(!run.partial||same)continue;
      run.blockStart+=delta;run.blockEnd+=delta;
      for(const b of run.items??[]){
        if(b.literal?.codeOrigin)b.literal.codeOrigin.blockStart=run.blockStart;
        if(b.gridPart)streamTable.shiftOrigin(b,run.blockStart);
      }
    }
  }
}
