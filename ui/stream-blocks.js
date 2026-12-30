// Maintain a small editing budget for ordinary runs. Promote only physical
// blocks that fit in the current window, never a synthetic continuation.
// No extra page reads, including for a block that crosses a 64 KiB seam.
const streamBlockLimit=16384;
// A cell edit changes the offsets held by later fragments. Re-check the
// physical end against the current source only when inserting a block.
// Never replace a selection or fetch and activate a different window here.
function blockInsertionPoint(fallback){
  const b=active?.block;
  if(!b?.gridPart&&!b?.literal&&b?.kind!=='context-pending')return active?.end??fallback;
  const kind=b.kind==='table-fragment'?'table':b.kind;
  const name={table:'表格',code:'代码块',math:'公式'}[kind]??'段落';
  const stop=()=>{notify('无法确认'+name+'末尾，请定位到结束处再插入块')};
  if(kind==='context-pending'||flow.reading||!flow.store)return stop();
  const {pieces,total}=flow.store,head=pieces[0].page;
  const last=pieces.at(-1).page===total-1,meta=head?flow.cachedContext(head):null;
  if(head&&!meta)return stop();
  const text=state.text;
  try{
    const {ranges}=call({op:'streamRanges',text,first:head===0,last,limit:4096,meta});
    const run=ranges.find(r=>r.start<=b.start&&r.end>b.start);
    if(!run?.partial||run.kind!==kind||run.blockEnd<b.end)return stop();
    let end=run.blockEnd;
    if(kind==='table'){
      // A clipped last row may look like a paragraph until its first pipe
      // arrives. For a carried table the previous header isn't in this
      // window, so only accept a following blank line or physical EOF.
      const next=text.indexOf('\n',end);
      if(!last&&next<0||run.carried&&text.slice(end,next<0?text.length:next).trim())return stop();
    }else if(kind==='code'){
      const tail=ranges.find(r=>r.end===end);
      if(!tail||!streamContext(text,tail,meta,last)?.literal?.suffix)return stop();
    }else if(kind!=='math'||run.carried||!equationBounds(text.slice(run.blockStart,end)))return stop();
    while(end>run.blockStart&&text[end-1]==='\n')end--;
    return end;
  }catch{return stop()}
}
function streamColumns(source){
  // Derive width from the separator, not possibly escaped pipes in a
  // heading or body. Ragged rows still expand to the full column count.
  const delimiter=source.split('\n',2)[1]?.trim();
  if(!delimiter)return 0;
  let columns=1-Number(delimiter.startsWith('|'))-Number(delimiter.endsWith('|'));
  for(const c of delimiter){
    if(c==='|'&&++columns>64)return 0;
  }
  return columns;
}
function streamTableFits(source,lines,preview=false){
  const rows=lines-1;
  if(rows<1||rows>(preview?1024:256))return false;
  const columns=streamColumns(source);
  return columns>0&&columns<=(preview?64:32)&&columns*rows<=(preview?2048:1024);
}
// A single 4096-unit run can hold over a thousand one-column rows. A
// ragged row can also expand to 64 cells. Split at physical line breaks,
// budgeting for a repeated header without inserting it in the source.
function splitStreamTables(ranges,text,meta){
  let result;
  for(const [i,r] of ranges.entries()){
    if(!r.partial||r.kind!=='table'||r.lines<8){
      result?.push(r);continue;
    }
    const header=r.carried?meta?.tableHead:text.slice(r.blockStart,Math.min(r.blockEnd,r.blockStart+4096));
    const columns=header&&streamColumns(header);
    if(!columns){result?.push(r);continue}
    const rows=Math.min(96,Math.floor(512/columns))-1;
    let start=r.start,lines=r.lines;
    let count=rows+(!r.carried&&start===r.blockStart?2:0);
    if(lines<=count){result?.push(r);continue}
    result??=ranges.slice(0,i);
    while(lines>count){
      let end=start;
      for(let j=0;j<count;j++)end=text.indexOf('\n',end)+1;
      result.push({...r,start,end,lines:count});
      start=end;lines-=count;count=rows;
    }
    result.push({...r,start,lines});
  }
  return result??ranges;
}
function foldStreamBlocks(ranges,text,{last=false,formulasOnly=false}={}){
  let folded=null,copied=0;
  for(let i=0;i<ranges.length;i++){
    const r=ranges[i];
    if(!r.partial||r.carried||r.start!==r.blockStart||
        r.blockEnd-r.start>streamBlockLimit)continue;
    const formula=r.kind==='math',table=r.kind==='table';
    if(formula&&r.end===r.blockEnd)continue;
    if(!formula&&(formulasOnly||!table&&r.kind!=='code'))continue;
    const source=text.slice(r.start,r.blockEnd);
    const lines=(source.match(/\n/g)?.length??0)+Number(!source.endsWith('\n'));
    if(formula){
      if(!equationBounds(source))continue;
    }else if(table){
      // A table needs a complete following line or physical EOF as proof
      // that another row cannot extend this apparent end of the block.
      if(!last&&text.indexOf('\n',r.blockEnd)<0)continue;
      if(!streamTableFits(source,lines))continue;
    }else{
      // If the final physical line ends at the I/O cut, its apparent
      // closing marker might still be followed by non-whitespace.
      if(!last&&r.blockEnd===text.length&&!source.endsWith('\n'))continue;
      // Bound line-number nodes independently of long, single-line source.
      if(lines>512||!completeFence(source))continue;
    }
    folded??=[];
    while(copied<i)folded.push(ranges[copied++]);
    folded.push({start:r.start,end:r.blockEnd,lines,blocks:1,
      kind:formula?'markdown':r.kind,partial:false});
    while(ranges[i].end<r.blockEnd)i++;
    copied=i+1;
  }
  if(!folded)return ranges;
  while(copied<ranges.length)folded.push(ranges[copied++]);
  return folded;
}
// A full-sized code run can orphan the closing line, or a very long
// first line can isolate the opener. Keep a lone marker with the body
// without promoting the result to a complete fence. streamContext still
// checks the actual marker, width, line boundary and available bytes.
function keepCodeDelimiters(ranges,text){
  let result;
  for(let i=0;i<ranges.length;i++){
    const row=ranges[i],prev=result?.at(-1)??ranges[i-1];
    if(row.kind==='code'&&row.partial&&prev?.kind==='code'&&prev.partial&&
       prev.blockStart===row.blockStart&&prev.end===row.start&&
       text[row.start-1]==='\n'&&(
         prev.start===prev.blockStart&&!prev.carried&&prev.lines===1||
         row.end===row.blockEnd&&row.lines===1&&/^ {0,3}(?:~{3,}|\x60{3,})[ \t]*\n?$/.test(text.slice(row.start,row.end)))){
      result??=ranges.slice(0,i);
      result[result.length-1]={...prev,end:row.end,lines:prev.lines+row.lines};
    }else result?.push(row);
  }
  return result??ranges;
}
