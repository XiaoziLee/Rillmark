// Bounds are in the same page-local UTF-16 coordinates as the Rust heading
// scanner. Duplicate titles are disambiguated by index, never by their text.
// Track only matching ancestors. Unmatched titles still close their siblings.
// Once the last retained chapter is closed the rest of the file is irrelevant.
function chapterMatches(query,limit=300){
  const number=/^#[1-9][0-9]*$/.test(query)?Number(query.slice(1))-1:null;
  const ranges=new Map(),open=[];
  let extra=false;
  function visit(row,index){
    while(open.length&&open.at(-1).start.level>=row.level)open.pop().end=row;
    if(number===null?row.key.includes(query):index===number){
      if(ranges.size<limit){
        const range={start:row};
        ranges.set(index,range);
        open.push(range);
      }else extra=true;
    }
    return !(extra&&!open.length||number!==null&&index>number&&!open.length);
  }
  return {ranges,visit,get extra(){return extra}};
}

function selectPrintChapter(run,image=false){
  if(!state.large||!flow.store||switching||pageBusy||composing||document.querySelector('dialog[open]'))return;
  const store=flow.store,box=document.createElement('dialog');
  box.id='chapter-picker';
  box.setAttribute('aria-labelledby','chapter-title');
  box.innerHTML='<form><strong id="chapter-title">按章节打印或另存 PDF</strong>'+
    '<input type="search" autofocus placeholder="输入标题或 #序号，例如 #301" aria-label="筛选标题">'+
    '<select size="8" aria-label="选择章节"></select>'+
    '<output aria-live="polite"></output>'+
    '<small>包含所选标题和全部下级内容。编号与目录在章内重新生成。封面和页眉页脚沿用整篇的打印设置。</small>'+
    '<div><button type="button">取消</button><button type="submit" disabled>打印…</button></div></form>';
  const query=box.querySelector('input'),list=box.querySelector('select'),info=box.querySelector('output');
  const [cancel,submit]=box.querySelectorAll('button');
  if(image){
    box.querySelector('strong').textContent='按章节导出图片';
    box.querySelector('small').textContent='仅包含所选标题及其下级内容，章内重新编号。图片过长时请选择较小的子章节。';
    submit.textContent='导出图片';
  }
  let job,stop,closed=false,found,timer,generation=0;
  function selection(){
    if(!list.value||!found)return;
    return found.ranges.get(Number(list.value));
  }
  function describe(){
    const range=selection();
    submit.disabled=!range;
    if(!list.options.length)return;
    info.textContent=!range?'请选择章节':range.end?'到「'+range.end.title+'」之前结束':'到文末结束';
    if(found?.extra)info.textContent+='。仅显示前 300 项，可输入更具体的标题或 #序号。';
  }
  function show(result){
    found=result;
    const nodes=document.createDocumentFragment();
    for(const [index,{start:row}] of result.ranges){
      const title=(index+1)+'  ·  H'+row.level+'  '+row.title;
      nodes.append(new Option(title,String(index)));
    }
    list.append(nodes);
    if(!list.options.length){
      info.textContent=job.rows.length?'没有匹配的标题':'未发现标题，可使用整篇'+(image?'导出':'打印');
      return;
    }
    list.selectedIndex=0;
    describe();
  }
  function refresh(wait=false){
    clearTimeout(timer);
    const token=++generation;
    found=null;
    submit.disabled=true;
    list.replaceChildren();
    if(job.error){info.textContent=job.error;return}
    const status=(next,total)=>{info.textContent='正在读取标题 · '+Math.floor(100*next/total)+'%'};
    if(!job.done){status(job.next,job.total);return}
    const result=chapterMatches(headingIndex.normalize(query.value));
    if(!job.limited&&!job.filter){
      for(const [index,row] of job.rows.entries())if(!result.visit(row,index))break;
      show(result);return;
    }
    // The outline can stop mid-chapter. Never mistake a truncated or
    // filtered prefix for EOF. Forget every result from an earlier query.
    status(0,1);
    const valid=()=>!closed&&token===generation&&flow.store===store&&box.open&&pageBusy;
    timer=setTimeout(async()=>{
      try{
        await headingIndex.scanRows(valid,result.visit,status);
        if(valid())show(result);
      }catch(error){if(valid())info.textContent=error.message}
    },wait?160:0);
  }
  function finish(){
    if(closed)return;
    closed=true;
    clearTimeout(timer);
    stop?.();
    const slot=pageReset.indexOf(finish);
    if(slot!==-1)pageReset.splice(slot,1);
    box.close();box.remove();
    if(store===flow.store&&pageBusy)lockPage(false);
  }
  list.onchange=describe;
  query.oninput=()=>{if(job?.done)refresh(true)};
  query.onkeydown=e=>{
    if(e.key==='Escape'&&!e.isComposing){e.preventDefault();e.stopPropagation();finish()}
  };
  cancel.onclick=finish;
  box.oncancel=e=>{e.preventDefault();finish()};
  box.onclose=finish;
  box.querySelector('form').onsubmit=e=>{
    e.preventDefault();
    const range=selection();
    if(!range||closed||flow.store!==store||!pageBusy||switching)return;
    const index=Number(list.value);
    finish();run(range,index);
  };
  document.body.append(box);box.showModal();
  lockPage(true);
  pageReset.push(finish);
  stop=headingIndex.watch(box,current=>{job=current;refresh()});
}
