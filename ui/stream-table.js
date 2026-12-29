// A tall table is split vertically, but the reader should still be able
// to follow one column. Keep only the last horizontal position per document.
const streamTable=(()=>{
  const last=new WeakMap();
  function same(a,b){
    return a&&b&&a.page===b.page&&a.header===b.header&&
      (a.offset==null||b.offset==null||a.offset===b.offset);
  }
  function mount(node,b){
    if(!b.gridPart)return;
    const scroll=node.querySelector(':scope>.table');
    const table=scroll?.querySelector('table');
    if(!table?.rows.length)return;
    table.title='按住 Alt 拖动可选择矩形区域';
    const {header,repeated,blockStart,blockPage}=b.gridPart,store=flow.store;
    const point=blockPage==null?store.point(blockStart):{page:blockPage};
    const key={...point,header};
    scroll.streamOrigin=key;
    table.style.setProperty('--fragment-columns',table.rows[0].cells.length);
    if(repeated&&table.tHead){
      table.tHead.dataset.repeated='';
      table.tHead.title='重复表头，请在原表头修改';
    }
    const saved=last.get(store);
    if(saved?.left&&same(saved,key)){
      // Mount runs before this element is connected. Its scroll width
      // becomes available only after insertion and the next layout.
      requestAnimationFrame(()=>{
        if(scroll.isConnected&&last.get(store)===saved)scroll.scrollLeft=saved.left;
      });
    }
    scroll.addEventListener('scroll',()=>{
      if(!scroll.isConnected||store!==flow.store)return;
      const left=scroll.scrollLeft,old=last.get(store);
      if(same(old,key)&&old.left===left)return;
      last.set(store,{...key,left});
      for(const sibling of paper.querySelectorAll('.table-fragment>.table')){
        if(sibling!==scroll&&same(sibling.streamOrigin,key)&&sibling.scrollLeft!==left)
          sibling.scrollLeft=left;
      }
    },{passive:true});
  }
  hooks.mount.push(mount);
  // Source rows do not include synthetic headings or literal half rows.
  // All offsets into the projection are relative to the owning fragment.
  function rows(b){
    const {rowsAt,rowsEnd,repeated}=b.gridPart;
    const text=state.text.slice(b.start,b.end);
    const result=[repeated?null:{start:0,end:text.indexOf('\n')}];
    for(let start=rowsAt;start<rowsEnd;){
      const nl=text.indexOf('\n',start);
      const end=nl<0?rowsEnd:Math.min(nl,rowsEnd);
      result.push({start,end});
      start=end+1;
    }
    return result;
  }
  function lineAt(b,cell){
    const line=rows(b)[cell.parentElement.rowIndex];
    if(!line)return;
    const start=b.start+line.start,end=b.start+line.end;
    return {start,end,text:state.text.slice(start,end),col:cell.cellIndex};
  }
  function point(b,e){
    const cell=e.target.closest('th,td');
    const line=cell&&lineAt(b,cell);
    if(!line)return;
    let span;
    try{span=call({op:'grid',action:'fragmentCell',text:line.text,col:line.col})}
    catch{return}
    const start=line.start+span.start,end=line.start+span.end;
    const {clientX:x,clientY:y}=e;
    const hit=document.caretPositionFromPoint?.(x,y)??document.caretRangeFromPoint?.(x,y);
    if(!hit)return end;
    const node=hit.offsetNode??hit.startContainer;
    return sourceOffset({start,end,node:cell},node,hit.offset??hit.startOffset)??end;
  }
  function open(b,cell){
    if(composing||pageBusy||state.readOnly||switching||!cell.isConnected||cell.contains(document.activeElement))return;
    const line=lineAt(b,cell);
    if(!line)return notify('重复表头仅供对照，请在原表头修改');
    try{
      const part=call({op:'grid',action:'fragmentCell',text:line.text,col:line.col});
      const at=line.start+part.start;
      draw(at,at,{still:true,fragmentRow:line.start,col:line.col});
    }catch(error){
      // A ragged row may have generated empty cells. Never write them
      // into the original Markdown without an explicit source edit.
      draw(line.start,line.end,{keepRange:true});
      notify(error.message);
    }
  }
  hooks.activate.push((node,b,text,opt)=>{
    if(!b.gridPart||opt.keepRange||opt.fragmentRow==null&&!opt.macEdge)return false;
    const lines=rows(b),last=opt.macEdge==='last',first=opt.macEdge==='first';
    const row=last?lines.length-1:first?0:lines.findIndex(r=>r&&r.start+b.start===opt.fragmentRow);
    // Repeated headers and truncated rows have no editable address here.
    if(!lines[row]||last&&lines[row].end!==text.length||first&&lines[row].start!==0)return false;
    const {start,end}=lines[row],col=last?streamColumns(b.gridPart.header)-1:first?0:opt.col;
    const source=text.slice(start,end);
    let data;
    try{data=call({op:'grid',action:'fragmentCell',text:source,col})}
    catch{return false}
    renderBlock(node,b);
    const table=node.querySelector(':scope>.table>table');
    const cell=table?.rows[row]?.cells[col];
    if(!cell||table.rows.length!==lines.length){
      node.replaceChildren();return false;
    }
    const scroll=table.parentElement;
    scroll.classList.add('grid-editor');
    const input=document.createElement('input');
    input.type='text';
    input.autocomplete='off';
    input.spellcheck=false;
    input.dataset.row=row;
    input.dataset.col=col;
    input.setAttribute('aria-label',(row===0?'表头':'表格片段第 '+row+' 行')+'，第 '+(col+1)+' 列');
    input.value=data.value;
    cell.replaceChildren(input);
    active.fragmentCell={input,command,capture:()=>({
      point:flow.store.point(b.start+start),source:data.source,col,value:data.value,
      selection:[input.selectionStart,input.selectionEnd,input.selectionDirection]
    })};
    function commit(value,typing,command=false){
      // Always start with the unmodified physical line. Returning to the
      // original value restores its precise padding and escapes.
      const next=call({op:'grid',action:'setFragmentCell',text:source,col,value});
      if(command){
        if(next.source.length>4096)throw Error('插入后表格行超过 4096 个字符，请使用更短的内容或图片地址');
        if(!streamCellPaste.fits(data.source,next.source))throw Error('插入后文稿将超过 2 MiB');
      }
      const delta=next.source.length-data.source.length;
      const write=()=>replaceActive(text.slice(0,start)+next.source+text.slice(end),typing);
      if(command)write();
      else macGridHistory.record(input,b.start+start,data.source,0,data.value,write);
      if(!row)b.gridPart.rowsAt+=delta;
      b.gridPart.rowsEnd+=delta;
      data=next;
      state.caret=b.start+start+data.end;
    }
    function command(action,value=''){
      if(composing||pageBusy||state.readOnly||switching)return false;
      if(active?.fragmentCell?.input!==input||!input.isConnected||input.value!==data.value||
         state.text.slice(b.start,b.end)!==text.slice(0,start)+data.source+text.slice(end)){
        notify('表格位置或原文已变化，请重新选择单元格');return false;
      }
      try{
        if(value.length>4096)throw Error('插入后表格行超过 4096 个字符，请使用图片地址');
        const edit=call({op:'edit',action,text:data.value,start:input.selectionStart,end:input.selectionEnd,value});
        commit(edit.text,false,true);
        input.value=data.value;
        input.focus({preventScroll:true});
        input.setSelectionRange(edit.start,edit.end);
        return true;
      }catch(error){notify(error.message);return false}
    }
    function sync(event){
      if(composing||event.isComposing||!node.isConnected||active?.node!==node||input.value===data.value)return;
      if(pageBusy||state.readOnly||switching){input.value=data.value;return}
      try{commit(input.value,event.type==='input')}
      catch(error){input.value=data.value;notify(error.message)}
    }
    input.addEventListener('compositionend',sync);
    input.addEventListener('input',sync);
    streamCellPaste.bind(input);
    bindStreamGridDrag(table,input);
    function rawRow(){
      const from=b.start+start;
      draw(from,from+data.source.length,{keepRange:true});
    }
    input.addEventListener('select-grid-row',rawRow);
    input.addEventListener('select-grid-cell',()=>input.select());
    input.addEventListener('contextmenu',e=>streamGridRows.menu(e,input));
    input.onkeydown=e=>{
      if(composing||e.isComposing||e.keyCode===229||pageBusy)return;
      const mod=e.ctrlKey||e.metaKey,key=e.key.toLowerCase();
      if(key==='f10'&&e.shiftKey||key==='contextmenu')return streamGridRows.menu(e,input);
      if(mod&&['l','e'].includes(key)&&!e.altKey&&!e.shiftKey){
        e.preventDefault();e.stopPropagation();
        return key==='l'?rawRow():input.select();
      }
      if(mod&&!e.altKey&&(e.shiftKey&&key==='backspace'||!e.shiftKey&&key==='enter')){
        e.preventDefault();e.stopPropagation();
        if(!e.repeat)streamGridRows.apply(input,key==='enter'?'After':'Delete');
        return;
      }
      if(mod&&e.altKey&&!e.shiftKey&&(key==='arrowup'||key==='arrowdown')){
        e.preventDefault();e.stopPropagation();
        if(!e.repeat)streamGridRows.move(input,key==='arrowup'?-1:1);
        return;
      }
      if(!['tab','enter','escape'].includes(key)||mod||e.altKey)return;
      if(key==='tab'&&macInlineTab.cell(e))return;
      if(key==='escape'){
        e.preventDefault();e.stopPropagation();
        draw();return;
      }
      const width=table.rows[0].cells.length;
      const index=row*width+col+(key==='enter'?width:1)*(e.shiftKey?-1:1);
      e.preventDefault();e.stopPropagation();
      const target=(index%width+width)%width;
      const next=table.rows[Math.floor(index/width)]?.cells[target];
      if(next&&lineAt(b,next))return open(b,next);
      streamGridPath.step(input,e.shiftKey?-1:1,target,!e.repeat&&!e.shiftKey);
    };
    input.focus({preventScroll:true});
    if(opt.selection)input.setSelectionRange(...opt.selection);
    else if(first)input.setSelectionRange(0,0);
    else input.setSelectionRange(input.value.length,input.value.length);
    state.caret=b.start+start+(first?data.start:data.end);
    return true;
  });
  return {open,point,rows,lineAt};
})();
