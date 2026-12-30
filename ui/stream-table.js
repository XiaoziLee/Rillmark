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
  function shiftOrigin(block,start){
    block.gridPart.blockStart=start;
    if(block.gridPart.blockPage!=null)return;
    const key=block.node?.querySelector(':scope>.table')?.streamOrigin;
    if(!key)return;
    // The scroll listener holds this same key. Keep a horizontal pan
    // associated with the shifted table when its next fragment mounts.
    const store=flow.store,saved=last.get(store),point=store.point(start);
    if(same(saved,key))Object.assign(saved,point);
    Object.assign(key,point);
  }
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
  // An I/O seam can move the repeated table heading and split the
  // fragment above us. Anchor a complete physical row, never the heading.
  function readingRow(b,view){
    const table=b.node.querySelector(':scope > .table table');
    if(!table)return;
    const lines=rows(b);
    if(lines.length!==table.rows.length)return;
    let visible;
    for(let i=1;i<lines.length;i++){
      const rect=table.rows[i].getBoundingClientRect();
      if(rect.top>=view.bottom)break;
      if(rect.bottom<=view.top||!rect.height)continue;
      const point={pos:b.start+lines[i].start,dy:rect.top-view.top,glyph:'row'};
      if(rect.top>=view.top&&rect.bottom<=view.bottom)return point;
      visible??=point;
    }
    return visible;
  }
  function rowBox(b,pos,source){
    const table=b.node.querySelector(':scope > .table table');
    if(!table)return;
    const lines=rows(b);
    if(lines.length!==table.rows.length)return;
    const i=lines.findIndex(line=>line&&b.start+line.start===pos);
    if(i<0||i===0&&source==null)return;
    if(source!=null&&state.text.slice(pos,b.start+lines[i].end)!==source)return;
    return table.rows[i].getBoundingClientRect();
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
  function open(b,cell,{direction=0,event,select=false}={}){
    if(composing||pageBusy||state.readOnly||switching||!cell.isConnected||cell.contains(document.activeElement))return;
    const line=lineAt(b,cell);
    if(!line)return notify('重复表头仅供对照，请在原表头修改');
    try{
      const part=call({op:'grid',action:'fragmentCell',text:line.text,col:line.col});
      const at=line.start+part.start;
      const mac=desktop&&window.__rillMac===true;
      let selection=select?[0,part.value.length]:direction>0?[0,0]:undefined,anchor;
      if(mac&&event&&event.button===0&&!event.shiftKey&&!event.metaKey&&!event.altKey&&!event.ctrlKey){
        const point=macGridPoint(event,cell,b);
        selection=point&&macGridPick(point,part.value)||selection;
        anchor={top:cell.getBoundingClientRect().top,scrollLeft:cell.closest('.table').scrollLeft};
      }
      if(!(mac&&active?.block===b&&active.fragmentCell?.move(cell,part,selection)))
        draw(at,at,{still:true,fragmentRow:line.start,col:line.col,selection});
      const input=active?.fragmentCell?.input;
      if(anchor&&input===document.activeElement)macGridAnchor(input,input.closest('.table'),anchor);
    }catch(error){
      // A ragged row may have generated empty cells. Never write them
      // into the original Markdown without an explicit source edit.
      if(direction||select)return notify(error.message);
      draw(line.start,line.end,{keepRange:true});
      notify(error.message);
    }
  }
  hooks.activate.push((node,b,text,opt)=>{
    if(!b.gridPart||opt.keepRange||opt.fragmentRow==null&&!opt.macEdge)return false;
    const lines=rows(b),last=opt.macEdge==='last',first=opt.macEdge==='first';
    const row=last?lines.length-1:first?0:lines.findIndex(r=>r&&r.start+b.start===opt.fragmentRow);
    // A split table owns its last line break. It terminates the physical
    // row only at the verified document end, never at a window boundary.
    const terminal=last&&b.end===state.text.length&&flow.store.pieces.at(-1).page===flow.store.total-1&&
      b.gridPart.rowsEnd===text.length&&text.endsWith('\n');
    if(!lines[row]||last&&lines[row].end!==text.length-Number(terminal)||first&&lines[row].start!==0)return false;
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
    editCell({node,b,text,table,lines,bind:bindStreamGridDrag(table)},cell,data,opt.selection??(first?[0,0]:null));
    return true;
  });
  function editCell(context,cell,data,selection){
    const {node,b,text,table,lines,bind}=context;
    const row=cell.parentElement.rowIndex,col=cell.cellIndex;
    const {start,end}=lines[row],source=text.slice(start,end);
    const reading=[...cell.childNodes],grip=cell.querySelector(':scope>.grid-grip');
    const mac=desktop&&window.__rillMac===true;
    const input=mac?macGridLines.create(data.value):document.createElement('input');
    if(!mac)input.value=data.value;
    const fresh=()=>mac?macGridLines.fresh(input,data.value):input.value===data.value;
    function refresh(){
      if(mac)macGridLines.update(input,data.value);
      else input.value=data.value;
    }
    input.autocomplete='off';
    input.spellcheck=false;
    input.dataset.row=row;
    input.dataset.col=col;
    input.setAttribute('aria-label',(row===0?'表头':'表格片段第 '+row+' 行')+'，第 '+(col+1)+' 列');
    cell.replaceChildren(input);
    if(grip)cell.append(grip);
    active.fragmentCell={input,command,move,capture:()=>({
      point:flow.store.point(b.start+start),source:data.source,col,
      value:mac?macGridLines.previous(input,data.value):data.value,
      selection:[input.selectionStart,input.selectionEnd,input.selectionDirection]
    })};
    if(mac)active.cellEdit=(target,edit)=>{
      if(target!==input||input!==active?.fragmentCell?.input||!input.isConnected||!fresh()||
         state.text.slice(b.start,b.end)!==text.slice(0,start)+data.source+text.slice(end))return false;
      macGridHistory.remember(input);
      commit(edit.raw,false,false,edit);
      if(input.localName==='input'&&edit.value!==edit.raw){
        const pos=b.start+start;
        draw(pos+data.start,pos+data.start,{still:true,fragmentRow:pos,col,selection:edit.selection});
      }else{
        refresh();
        input.setSelectionRange(...edit.selection);
      }
      return true;
    };
    function move(next,part,range){
      // Restore the actual reader nodes, including formulas. A changed
      // row needs a new projection first. Give each visit a fresh input
      // so a late paste or window read cannot target another equal cell.
      if(next===cell||next.closest('table')!==table||!input.isConnected||!fresh()||
         data.source!==source||state.text.slice(b.start,b.end)!==text||flow.reading||
         streamSelection.current||streamGridSelection.current)return false;
      cell.replaceChildren(...reading);
      editCell(context,next,part,range);
      active.fragmentCell.input.scrollIntoView({block:'nearest',inline:'nearest'});
      return true;
    }
    function commit(value,typing,command=false,edit){
      // Always start with the unmodified physical line. Returning to the
      // original value restores its precise padding and escapes.
      const next=call({op:'grid',action:'setFragmentCell',text:source,col,value});
      if(command||edit){
        if(next.source.length>4096)throw Error('插入后表格行超过 4096 个字符，请使用更短的内容或图片地址');
        if(!streamCellPaste.fits(data.source,next.source))throw Error('插入后文稿将超过 2 MiB');
      }
      const delta=next.source.length-data.source.length;
      const write=run=>replaceActive(text.slice(0,start)+next.source+text.slice(end),mac?run:typing);
      if(command)write();
      else macGridHistory.record(input,b.start+start,data.source,0,data.value,write,edit);
      if(!row)b.gridPart.rowsAt+=delta;
      b.gridPart.rowsEnd+=delta;
      data=next;
      state.caret=b.start+start+data.end;
    }
    function command(action,value=''){
      if(composing||pageBusy||state.readOnly||switching)return false;
      if(active?.fragmentCell?.input!==input||!input.isConnected||!fresh()||
         state.text.slice(b.start,b.end)!==text.slice(0,start)+data.source+text.slice(end)){
        notify('表格位置或原文已变化，请重新选择单元格');return false;
      }
      try{
        if(value.length>4096)throw Error('插入后表格行超过 4096 个字符，请使用图片地址');
        const source=pos=>mac?macGridLines.source(input,pos):pos;
        const edit=call({op:'edit',action,text:data.value,start:source(input.selectionStart),end:source(input.selectionEnd),value});
        commit(edit.text,false,true);
        refresh();
        input.focus({preventScroll:true});
        const field=pos=>mac?macGridLines.field(input,pos):pos;
        input.setSelectionRange(field(edit.start),field(edit.end));
        return true;
      }catch(error){notify(error.message);return false}
    }
    function sync(event){
      if(composing||event.isComposing||!input.isConnected||active?.fragmentCell?.input!==input||fresh())return;
      if(pageBusy||state.readOnly||switching)return refresh();
      try{
        if(mac)macGridFormat.complete(input);
        commit(mac?macGridLines.change(input):input.value,event.type==='input');
      }
      catch(error){refresh();notify(error.message);return}
      if(mac)refresh();
    }
    input.addEventListener('compositionend',sync);
    input.addEventListener('input',sync);
    streamCellPaste.bind(input);
    bind(input);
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
      const arrow=mac&&key.startsWith('arrow')&&
        macGridArrow(e,row,col,table.rows[0].cells.length);
      const select=mac&&!mod&&!e.altKey&&(key==='tab'||key==='enter');
      if(arrow||select){
        if(select&&!macGridCanMove(e))return;
        if(input!==active?.fragmentCell?.input||streamGridSelection.current||
           !fresh()||state.text.slice(b.start,b.end)!==text.slice(0,start)+data.source+text.slice(end))return;
      }
      if(arrow){
        const {direction,vertical}=arrow;
        // A typed edit may already have changed the final row's length.
        // Leave an outward key at a known document edge in the input.
        if(!vertical&&(arrow.row<0||arrow.row===lines.length&&b.end===state.text.length&&
           flow.store.pieces.at(-1).page===flow.store.total-1&&b.gridPart.rowsEnd===b.end-b.start))return;
        e.preventDefault();e.stopPropagation();
        const next=table.rows[arrow.row]?.cells[arrow.col];
        if(next&&lineAt(b,next))return open(b,next,{direction});
        if(vertical){
          const line=lineAt(b,cell);
          if(line&&macGridBoundary(direction<0,input,line))return;
        }
        // The first visual row may be a repeated heading. Navigate
        // from the real source row, without the Tab append behavior.
        return streamGridPath.step(input,direction,arrow.col,{selection:direction>0?[0,0]:undefined,quiet:!vertical});
      }
      if(!['tab','enter','escape'].includes(key)||mod||e.altKey)return;
      if(key==='tab'&&macInlineTab.cell(e))return;
      if(key==='escape'){
        e.preventDefault();e.stopPropagation();
        draw();return;
      }
      if(select&&key==='enter'&&e.shiftKey){
        e.preventDefault();e.stopPropagation();
        const edit=macGridLines.insert(input);
        macGridHistory.remember(input);
        try{commit(edit.raw,false,false,edit)}
        catch(error){notify(error.message);return}
        const pos=b.start+start;
        draw(pos+data.start,pos+data.start,{still:true,fragmentRow:pos,col,selection:edit.selection});
        return;
      }
      const width=table.rows[0].cells.length;
      const index=row*width+col+(key==='enter'?width:1)*(e.shiftKey?-1:1);
      e.preventDefault();e.stopPropagation();
      const target=(index%width+width)%width;
      const next=table.rows[Math.floor(index/width)]?.cells[target];
      if(next&&lineAt(b,next))return open(b,next,{select});
      if(select&&key==='enter'){
        const line=lineAt(b,cell);
        if(line&&macGridBoundary(false,input,line))return;
        // A window edge alone does not justify creating a row. Look for
        // the physical successor, with the current input kept alive.
        return streamGridPath.step(input,1,col,{select});
      }
      streamGridPath.step(input,e.shiftKey?-1:1,target,{extend:!e.repeat&&!e.shiftKey,select});
    };
    input.focus({preventScroll:true});
    if(selection)input.setSelectionRange(...selection);
    else input.setSelectionRange(input.value.length,input.value.length);
    state.caret=b.start+start+(selection?.[1]===0?data.start:data.end);
  }
  return {open,point,rows,lineAt,shiftOrigin,readingRow,rowBox};
})();
