// Stage editable pages only. A physical row which straddles a page belongs
// to the later staged page. Its original bytes stay on the old undo pages.
const streamGridColumnPlan=(()=>{
  const changed='表格所在的原文已变化，未修改文稿';
  const budget='整列操作需要的撤销数据超过 8 MiB 或 256 个区段，未修改文稿';
  const delay=()=>new Promise(resolve=>setTimeout(resolve,0));
  function skip(raw,page,origin){
    const plain=pagePlain(raw,page);
    let offset=origin.offset;
    if(origin.line!=null){
      offset=0;
      for(let i=0;i<origin.line;i++){
        offset=plain.indexOf('\n',offset)+1;
        if(!offset)throw Error(changed);
      }
    }
    if(!Number.isSafeInteger(offset)||offset<0||offset>plain.length||
      offset&&plain[offset-1]!=='\n')throw Error(changed);
    let end=Number(!page&&raw.startsWith('\ufeff'));
    for(let i=0;i<offset;i++){
      if(raw[end]==='\r'&&raw[end+1]==='\n')end++;
      end++;
    }
    return {offset,end};
  }
  function boundary(text,eof){
    if(eof&&text.length<=65536)return text.length;
    let limit=Math.min(text.length,65536);
    if(text[limit-1]==='\r'&&text[limit]==='\n')limit--;
    return Math.max(text.lastIndexOf('\n',limit-1),text.lastIndexOf('\r',limit-1))+1;
  }
  // Alignment is encoded once in the physical header. In particular, do
  // not build an undo copy of millions of unchanged body cells.
  async function align({store,edits,origin,snap,action,valid,dense}){
    const records=[],pages=[],changes=[],encoder=new TextEncoder();
    const size=text=>encoder.encode(text).length;
    const check=()=>{if(!valid())throw Error('已取消整列操作')};
    const header=origin.header;
    const marker=call({op:'grid',action:'fragmentAlign',text:header,col:snap.col,value:action});
    let seen='',base=0,read=0,bytes=0;
    for(let page=origin.page;page<store.total&&pages.length<16;page++){
      check();
      const entry=dense==null?(await store.fetch(page,1))[0]:{page:0,text:dense};
      check();
      const edit=edits.get(page);
      if(entry.page!==page||edit&&entry.text!==edit.original)throw Error(changed);
      const raw=edit?.text??entry.text;
      if(raw.length>4*1024*1024||(read+=size(raw))>4*1024*1024)throw Error(budget);
      const text=pagePlain(raw,page);
      if(!pages.length)base=skip(raw,page,origin).offset;
      seen+=text.slice(pages.length?0:base).slice(0,header.length+1-seen.length);
      records.push(entry);pages.push({page,text:raw});
      if(seen.length>header.length)break;
    }
    if(seen!==header+'\n'&&!(seen===header&&pages.at(-1)?.page===store.total-1))throw Error(changed);
    if(marker.same)throw Error('当前列已使用此对齐方式');
    const result=call({op:'streamEdit',start:base+marker.start,end:base+marker.end,
      value:marker.value,pages});
    const target={...snap,point:{...snap.point}};
    for(const {page,text:after} of result.pages){
      const i=page-origin.page,before=pages[i].text;
      const {text:original,offset,next,leftCR,rightLF}=records[i];
      const oldSize=size(before),newSize=size(after);
      bytes+=oldSize+newSize;
      if(bytes>8*1024*1024)throw Error(budget);
      if(dense!=null&&newSize+size(serialized())-oldSize>LIMIT)
        throw Error('处理后文稿将超过 2 MiB，未修改文稿');
      changes.push({page,offset,next,leftCR,rightLF,original,before,after});
      if(page===snap.point.page&&!(page===origin.page&&snap.point.offset===base)){
        target.point.offset+=pagePlain(after,page).length-pagePlain(before,page).length;
        if(target.point.offset<0)throw Error(changed);
      }
    }
    if(!changes.length)throw Error(changed);
    return {target,records,changes,bytes};
  }
  async function prepare({store,edits,origin,snap,action,valid,progress,dense}){
    const encoder=new TextEncoder(),size=s=>encoder.encode(s).length;
    function check(){if(!valid())throw Error('已取消整列操作')}
    let first=true,done=false,carry='',pending=null,target,modified=false;
    let rows=0,filled=0,bytes=0;
    const changes=[],records=[];
    if(origin.page>snap.point.page||origin.page<0||snap.point.page>=store.total)throw Error(changed);
    if(snap.point.page-origin.page>=256)throw Error(budget);
    for(let page=origin.page;page<store.total&&!done;page++){
      check();
      if(records.length>=256)throw Error(budget);
      const entry=dense==null?(await store.fetch(page,1))[0]:{page:0,text:dense};
      check();
      const edit=edits.get(page),{text:original,offset,next,leftCR,rightLF}=entry;
      if(entry.page!==page||edit&&edit.original!==original)throw Error(changed);
      const before=edit?.text??original;
      if(before.length>4*1024*1024)throw Error(budget);
      const start=page===origin.page?skip(before,page,origin):{offset:0,end:0};
      let after=before.slice(0,start.end),work=carry+before.slice(start.end);
      const eof=page+1===store.total;
      if(page===snap.point.page){
        pending=pagePlain(carry,1).length+snap.point.offset-start.offset;
        if(pending<0)throw Error(changed);
      }
      while(work){
        const cut=boundary(work,eof);
        if(!cut)break;
        const text=work.slice(0,cut),plain=pagePlain(text,1);
        if(first&&!(eof&&cut===work.length)&&plain.length<=origin.header.length)break;
        const locate=pending!=null&&pending<plain.length;
        const result=call({op:'gridColumn',text,value:origin.header,action,
          first,col:snap.col,row:locate?pending+1:0});
        modified||=result.text!==text;
        if(locate){
          if(result.focus?.before!==snap.source)throw Error(changed);
          const {source,col,offset}=result.focus;
          target={source,col,point:{page,offset:pagePlain(after,page).length+offset}};
          if(action==='moveLeft'||action==='moveRight')target.selection=snap.selection;
          pending=null;
        }else if(pending!=null)pending-=plain.length;
        first=false;
        rows+=result.rows;filled+=result.filled;
        after+=result.text;
        work=work.slice(cut);
        if(result.done){after+=work;work='';done=true;break}
        if(work.length>65536){await delay();check()}
      }
      if(work.length>8192||eof&&work.length)throw Error('无法核对跨段表格行，未修改文稿');
      carry=work;
      records.push(entry);
      if(after!==before){
        const oldBytes=size(before),newBytes=size(after);
        bytes+=oldBytes+newBytes;
        if(bytes>8*1024*1024)throw Error(budget);
        // Ordinary dense documents store BOM and per-line endings outside
        // the LF projection. Column edits leave the line count unchanged.
        if(dense!=null&&newBytes+size(serialized())-oldBytes>LIMIT)
          throw Error('处理后文稿将超过 2 MiB，未修改文稿');
        changes.push({page,offset,next,leftCR,rightLF,original,before,after});
      }
      progress(rows);
      if(!done&&!eof)await delay();
    }
    check();
    if(!target||carry)throw Error(changed);
    if(!modified||!changes.length)throw Error('整表内容没有变化');
    return {changes,records,target,rows,filled,bytes};
  }
  return {prepare,align};
})();
