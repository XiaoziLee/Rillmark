// A delayed replacement and its following keys are one transaction. Replay
// the keys around the join, never on a stale textarea or on the old selection.
// In particular a combining mark can join a character outside the insertion.
const streamDeletes=(()=>{
  const failed=()=>Error('无法确认完整字符边界，未替换选区或保存');
  const maxDeletes=32,maxInput=1048576,encoder=new TextEncoder();
  function record(job,text,backwards,word){
    if(!text&&job.replaced&&!job.replay){
      job.replay={steps:[(job.pair?.left??'')+job.value],suffix:job.pair?.right??'',
        left:[],right:[],bytes:job.bytes};
    }
    if(!job.replay)return;
    const {steps}=job.replay;
    // Store one string between successive delete keys. Bound cumulative
    // input even if a single backspace removes many combining marks.
    if(text){
      if(text.length>maxInput||(job.replay.bytes+=encoder.encode(text).length)>maxInput)
        throw Error('等待读取时输入超过 1 MiB，未替换选区或保存');
      steps[steps.length-1]+=text;
    }else if(steps.length<2*maxDeletes)steps.push({backwards,word},'');
    else throw Error('等待读取时连续删除超过 32 次，未替换选区或保存');
  }
  function plan(job){
    const {item:{data,store},replay:{left,right,steps,suffix}}=job;
    const {start,end}=data.span;
    const rows=[...left,...data.records,...right];
    const first=rows[0].entry.page,last=rows.at(-1).entry.page;
    for(const {entry,before} of rows){
      const edit=pageEdits.get(entry.page);
      if((edit?.text??entry.text)!==before||edit&&edit.original!==entry.text)throw failed();
    }
    const plain=({entry,before})=>pagePlain(before,entry.page);
    const prefix=left.map(plain).join('')+plain(data.records[0]).slice(0,start.offset);
    const tail=plain(data.records.at(-1)).slice(end.offset)+right.map(plain).join('');
    let a=prefix.length,b=tail.length,at=a,body=prefix+suffix+tail,skipped=false;
    function more(back){
      const edge=back?left:right,page=back?first-1:last+1;
      if(edge.length>=2||page<0||page>=store.total)throw failed();
      return {read:store.fetch(page,1).then(([entry])=>{
        const edit=pageEdits.get(page);
        if(entry?.page!==page||edit&&entry.text!==edit.original||
           (edit?.text??entry.text).length>maxInput)throw failed();
        const row={entry,before:edit?.text??entry.text};
        if(back)edge.unshift(row);else edge.push(row);
      })};
    }
    for(const step of steps){
      if(typeof step==='string'){
        if(!step)continue;
        const value=step.replace(/\r\n?/g,'\n');
        body=body.slice(0,at)+value+body.slice(at);
        at+=value.length;
        continue;
      }
      const {backwards,word}=step;
      let range=graphemeAt(body,backwards?at-1:at);
      if(!range){
        if(backwards?first>0:last<store.total-1)return more(backwards);
        continue; // beginning or end of the actual document
      }
      if(word){
        range=streamWordRange(body,at,backwards);
        if(!range){skipped=true;continue}
      }
      const [from,to]=range;
      if(to-from>4096)throw failed();
      if(incompleteWindowCluster(body,range,first>0,false))return more(true);
      if(last<store.total-1&&to===body.length)return more(false);
      a=Math.min(a,from);
      b=Math.min(b,body.length-to);
      body=body.slice(0,from)+body.slice(to);
      at=from;
    }
    const margins={left:prefix.length-a,right:tail.length-b};
    const result={value:body.slice(a,body.length-b),trailing:body.length-b-at,data,skipped};
    if(!margins.left&&!margins.right)return result;
    function point(page,offset){
      while(offset<0){
        page--;
        offset+=plain(rows[page-first]).length;
      }
      while(offset>plain(rows[page-first]).length){
        offset-=plain(rows[page-first]).length;
        page++;
      }
      return {page,offset};
    }
    const span={...data.span,start:point(start.page,start.offset-margins.left),
      end:point(end.page,end.offset+margins.right)};
    result.data=streamSpan.project(store,pageEdits,span,rows.map(r=>r.entry));
    result.margins=margins;
    return result;
  }
  return {record,plan};
})();
