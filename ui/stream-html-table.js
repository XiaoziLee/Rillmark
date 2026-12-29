// Reuse the Rust table parser on complete physical rows. Reintroduce the
// header for alignment in each batch, but emit and resolve its pictures once.
function streamTableBatches(buffer,limit,render,project,close){
  const lines=buffer.slice(0,4096).split('\n',3);
  if(lines.length<3)return;
  const head=lines[0]+'\n'+lines[1]+'\n';
  const columns=streamColumns(head);
  if(!columns)return;
  const rows=Math.min(512,Math.floor(2048/columns)-1);
  let started=false;
  async function finish(consumed,literal=false){
    if(started)await close?.();
    return {consumed,done:true,literal};
  }
  return async (source,last)=>{
    const prefix=started?0:head.length;
    if(last&&source.length===prefix)return finish(0,!started);
    const max=limit-head.length;
    let end=prefix;
    for(let row=0;row<rows&&end<source.length;row++){
      const newline=source.indexOf('\n',end);
      if(newline<0&&!last)break;
      const next=newline<0?source.length:newline+1;
      if(next-prefix>max)break;
      end=next;
    }
    // A single oversized row cannot be split without inventing cells.
    if(end===prefix){
      if(last||source.length-prefix>max)return finish(0,true);
      return {consumed:0};
    }
    const batch=head+source.slice(prefix,end),block=render(batch);
    if(block?.kind!=='table')return finish(0,true);
    // The editor excludes the final line terminator from the editable range.
    // Consume that terminator, never the blank line that may follow it.
    const boundary=block.end+Number(batch[block.end]==='\n');
    if(boundary<=head.length)return finish(0,!started);
    if(!await project(block,batch.slice(0,boundary),started))return finish(0,true);
    started=true;
    const consumed=prefix+boundary-head.length;
    if(consumed<end||last&&consumed===source.length)return finish(consumed);
    return {consumed};
  };
}

function streamHtmlTable(buffer,limit,render,clean,write,project){
  return streamTableBatches(buffer,limit,render,async (block,text,started)=>{
    // Only the accepted rows belong to this batch. The probe may have
    // parsed another paragraph after the table, including its equations.
    if(project)block=project(block,text);
    const separator=block.html.indexOf('<tbody>');
    if(separator<0||!block.html.includes('</tbody>'))return false;
    // A template containing only tr elements is parsed differently in some
    // engines. Keep the table wrapper until the normal HTML projection ends.
    const whole=await clean(started?'<table>'+block.html.slice(separator):block.html);
    const inner=whole.indexOf('<tbody>'),close=whole.lastIndexOf('</tbody>');
    if(inner<0||close<inner)throw Error('无法完整导出长表格');
    await write(whole.slice(started?inner+7:0,close));
    return true;
  },()=>write('</tbody></table>\n'));
}

// Request the first block separately even if the last batch also contains
// prose. No HTML, link resolution or TeX layout is needed for plain text.
function streamPlainTable(buffer,limit,write){
  const inline=state.inline;
  const extent=text=>{
    const first=call({op:'streamRanges',text,first:false,last:true,limit}).ranges[0];
    if(first?.kind!=='table')return;
    // The parser span can include the blank line after the final row.
    const span=text.slice(0,first.blockEnd);
    const newline=span.indexOf('\n',span.trimEnd().length);
    return {kind:first.kind,end:newline<0?span.length:newline};
  };
  return streamTableBatches(buffer,limit,extent,async (block,text,started)=>{
    const value=call({op:'plainText',text,first:false,inline});
    const end=value.indexOf('\n');
    if(end<0)return false;
    await write(started?value.slice(end+1):value);
    return true;
  });
}
