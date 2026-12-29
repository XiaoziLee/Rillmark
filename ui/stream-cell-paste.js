// A paste that starts in a single cell may need rows beyond the viewport.
// Read just those physical rows. Never rebind the editor, modify the file
// or move the selection until the entire rectangle has been validated.
const streamCellPaste=(()=>{
  const limit=256*1024;
  const stale='表格位置或原文已变化，请重新粘贴';
  const tooLong='每次最多粘贴 512 行、4096 格和 256 KiB 的表格数据';
  let serial=0;
  hooks.start.push(()=>{
    const cancel=()=>serial++;
    pageReset.push(cancel);pageChanged.push(cancel);
  });
  async function read(store,start,count,current){
    const records=[];
    let text='',from=0;
    for(let page=start.page;page<store.total&&records.length<16;page++){
      const loaded=store.pieces.find(p=>p.page===page);
      const entry=!state.large?{page:0,text:state.text}:loaded?.entry??(await store.fetch(page,1))[0];
      if(!current())throw Error(stale);
      const edit=pageEdits.get(page),raw=edit?.text??entry.text;
      if(entry.page!==page||edit&&edit.original!==entry.text||state.large&&loaded&&loaded.raw!==raw)
        throw Error(stale);
      if(state.large&&raw.length>1048576)throw Error(tooLong);
      const plain=state.large?pagePlain(raw,page):raw;
      const offset=page===start.page?start.offset:0,base=text.length;
      if(offset>plain.length)throw Error(stale);
      records.push({entry,before:raw});
      text+=plain.slice(offset,offset+limit-base+1);
      for(;;){
        let end=text.indexOf('\n',from);
        if(end<0){
          if(text.length>limit)throw Error(tooLong);
          if(page+1<store.total)break;
          if(count!==1||from===text.length)throw Error('表格没有足够的数据行，请先插入空行');
          end=text.length;
        }
        if(end===from)throw Error('粘贴范围超过当前表格，请先插入空行');
        if(!--count)return {text:text.slice(0,end),records,
          span:{start,end:{page,offset:offset+end-base}}};
        from=end+1;
      }
    }
    throw Error(tooLong);
  }
  function fits(before,after){
    if(state.large)return true;
    // The replacement has the same physical lines as the original.
    // Unchanged BOM and per-line CRLF bytes are counted by serialized().
    const bytes=s=>new TextEncoder().encode(s).length;
    return bytes(serialized())+bytes(after)-bytes(before)<=LIMIT;
  }
  async function paste(input,tsv){
    if(state.readOnly||composing||switching||pageBusy||document.activeElement!==input)return;
    if(flow.reading||pendingSave!==null)return notify('正在读取或保存文稿，请稍后重新粘贴');
    const owner=active,snap=streamGridPath.capture(),store=flow.store;
    if(!snap||!store||owner.fragmentCell.input!==input)return;
    const token=++serial,pieces=store.pieces,body=state.text,start=store.local(snap.point);
    const current=()=>serial===token&&active===owner&&store===flow.store&&store.pieces===pieces&&
      !state.raw&&!state.readOnly&&!composing&&!switching&&!pageBusy&&!flow.reading&&pendingSave===null&&
      state.text===body&&document.activeElement===input&&input.isConnected&&input.value===snap.value&&
      input.selectionStart===snap.selection[0]&&input.selectionEnd===snap.selection[1];
    try{
      if(tsv.length>limit)throw Error(tooLong);
      const {width,height}=call({op:'grid',action:'fragmentPasteShape',value:tsv});
      if(snap.col+width>input.closest('table').rows[0].cells.length)
        throw Error('表格没有足够的列，请先插入空列');
      if(start==null||body.slice(start,start+snap.source.length)!==snap.source)throw Error(stale);
      const heading=input.dataset.row==='0',part=owner.block.gridPart;
      const data=await read(store,snap.point,height+Number(heading&&height>1),current);
      if(!current())throw Error(stale);
      const text=heading?(height===1?body.slice(start,start+part.rowsAt).replace(/\n$/,''):data.text):
        part.header+'\n'+data.text;
      const plan=call({op:'grid',action:'fragmentPasteCell',text,row:heading?0:1,col:snap.col,value:tsv});
      if(plan.value===data.text)return notify('选区内容没有变化');
      if(!fits(data.text,plan.value))throw Error('粘贴后文稿将超过 2 MiB，未修改文稿');
      if(!state.large){
        const at=start+1;
        editCommands.record([at,at,'none'],[at,at,'none'],()=>replaceRange(start,start+data.text.length,plan.value));
        draw(at,at,{fragmentRow:start,col:snap.col,still:true});
        return;
      }
      // Recheck raw snapshots and build one undo record, including pages
      // which were never in the viewport. Restore the top-left cell only.
      const edit=streamCut.plan(data,plan.value);
      const point=snap.point,anchor={start:point,end:point,direction:'none'};
      edit.to=point;edit.selection={before:anchor,after:anchor};
      restoreEdits(pageEdits,edit.changes,'after');
      pageChanged.forEach(fn=>fn(edit));
      flow.afterSpan(point,data.records.map(r=>r.entry),false);
      status();
      await streamGridPath.restore({point,col:snap.col,source:plan.value.split('\n',1)[0]});
    }catch(error){
      if(store===flow.store&&token===serial)notify(error.message);
    }
  }
  function bind(input){
    input.addEventListener('paste',e=>{
      if(e.defaultPrevented||!e.clipboardData||e.clipboardData.files.length)return;
      const value=e.clipboardData.getData('text/plain');
      if(!/[\n\r\t]/.test(value))return;
      e.preventDefault();e.stopPropagation();
      void paste(input,value);
    });
  }
  return {bind,fits};
})();
