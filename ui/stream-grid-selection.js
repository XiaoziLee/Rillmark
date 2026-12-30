// A projection owns only the currently validated source window. Keep the
// rectangle in source rows, independently of synthetic headings, DOM order
// and which of the adjacent fragments the virtualizer still has mounted.
const streamGridSelection=(()=>{
  let selection,drag,field,hint,suppress=false;
  const ready=()=>flow.store&&!state.raw&&!pageBusy&&!switching&&!composing;
  function clear(){
    if(!selection)return;
    clearTimeout(selection.pending);
    const dialog=selection.dialog;
    selection=null;
    dialog?.close();dialog?.remove();
    for(const el of paper.querySelectorAll('.table-fragment [aria-selected]'))el.removeAttribute('aria-selected');
    field.remove();hint.remove();
    document.body.classList.remove('stream-grid-active');
  }
  function valid(){
    if(!selection)return false;
    const {store,source,head,pending}=selection;
    if(store===flow.store&&!state.raw&&head===store.pieces[0].page){
      if(source===state.text)return true;
      // A cold first window can grow while the user holds Shift. All
      // coordinates remain valid only when the entire prefix agrees.
      if(state.text.startsWith(source)){
        const current=selection;
        current.source=state.text;
        if(pending)queueMicrotask(()=>{
          if(current!==selection||pending!==current.pending||!ready()||!valid())return;
          clearTimeout(pending);
          current.pending=null;
          step('ArrowDown',false);
        });
        return true;
      }
    }
    clear();return false;
  }
  function hit(target){
    const cell=target?.closest('th,td'),b=cell&&blocks.find(b=>b.gridPart&&b.node.contains(cell));
    if(!b)return;
    const line=streamTable.lineAt(b,cell);
    if(!line)return;
    const {blockStart,header,blockPage}=b.gridPart;
    return {...line,blockStart,header,blockPage,heading:!cell.parentElement.rowIndex};
  }
  function same(a,b){
    return a.blockStart===b.blockStart&&a.header===b.header&&a.blockPage===b.blockPage;
  }
  function cells(fn){
    const {anchor}=selection;
    for(const b of blocks){
      if(!b.gridPart||!same(anchor,b.gridPart))continue;
      const table=b.node.querySelector(':scope>.table>table');
      if(!table)continue;
      const source=streamTable.rows(b);
      for(const [i,line] of source.entries()){
        if(!line||!table.rows[i])continue;
        fn(b.start+line.start,table.rows[i]);
      }
    }
  }
  function paint(refresh){
    if(!valid()||!refresh)return;
    const {top,bottom,left,right}=selection;
    cells((start,row)=>{
      const inside=start>=top.start&&start<=bottom.start;
      for(const cell of row.cells){
        const marked=inside&&cell.cellIndex>=left&&cell.cellIndex<=right;
        if(marked)cell.setAttribute('aria-selected','true');
        else cell.removeAttribute('aria-selected');
      }
    });
  }
  function extend(edge){
    if(!valid()||!edge)return;
    const {anchor}=selection;
    if(!same(anchor,edge))return;
    const [top,bottom]=anchor.start<=edge.start?[anchor,edge]:[edge,anchor];
    const left=Math.min(anchor.col,edge.col),right=Math.max(anchor.col,edge.col);
    const width=right-left+1;
    const tooLarge=()=>{clear();notify('矩形选区过大，请分次选择，每次最多 512 行、4096 格')};
    if(bottom.end-top.start>256*1024)return tooLarge();
    let height=0;
    for(let i=top.start;i>=0&&i<=bottom.start;){
      if(++height>513)return tooLarge();
      i=state.text.indexOf('\n',i);
      if(i<0)break;
      i++;
    }
    if(top.heading&&bottom.start!==top.start)height--;
    if(height>512||height*width>4096)return tooLarge();
    clearTimeout(selection.pending);
    Object.assign(selection,{edge,top,bottom,left,right,height,pending:null});
    hint.textContent=height+' 行 × '+width+' 列　Shift 扩选　⌘/Ctrl+C 复制'+
      (state.readOnly?'':(top.heading?'':'　⌘/Ctrl+X 剪切')+'　⌘/Ctrl+V 粘贴同尺寸数据')+'　Esc 取消';
    if(!top.heading&&!state.readOnly){
      const actions=document.createElement('div');
      for(const [action,label,shortcut] of [
        ['Clear','清空内容','Delete'],
        ['Before','上方插入 '+height+' 行','Shift+Enter'],
        ['After','下方插入 '+height+' 行','Enter'],
        ['Up','上移所选行','Alt+↑'],
        ['Down','下移所选行','Alt+↓'],
        ['Delete','删除所选行…','Shift+Backspace']
      ]){
        const button=document.createElement('button');
        button.type='button';button.textContent=label;
        const prefix=shortcut.startsWith('Alt+')?'':'⌘/Ctrl+';
        button.title=action==='Clear'?'只清空所选单元格 (Delete / Backspace)':label+' ('+prefix+shortcut+')';
        button.onclick=()=>action==='Clear'?clearCells():editRows(action);
        actions.append(button);
      }
      hint.append(actions);
    }
    paint(true);
  }
  function begin(target){
    if(!ready())return;
    const anchor=hit(target);
    if(!anchor)return;
    clear();streamSelection.clear();getSelection()?.removeAllRanges();
    const store=flow.store;
    selection={anchor,source:state.text,store,head:store.pieces[0].page,
      restore:active?.fragmentCell?.input,snapshot:streamGridPath.capture()};
    field.readOnly=state.readOnly;
    document.body.append(field,hint);
    document.body.classList.add('stream-grid-active');
    field.focus({preventScroll:true});field.select();
    extend(anchor);
    if(state.large&&store.pieces.length<3&&state.text.length-anchor.end<8192)flow.schedule();
  }
  function projection({top,bottom,height}){
    // The separator never turns into data. Include it once so the Rust
    // parser can validate escaped pipes, padding and sparse rows.
    let text=state.text.slice(top.start,bottom.end);
    if(!top.heading)text=top.header+'\n'+text;
    else if(height===1)text+='\n'+top.header.split('\n')[1];
    return text;
  }
  function copy(e){
    e.preventDefault();e.stopPropagation();
    if(!valid()||!ready())return;
    if(selection.pending)return notify('正在读取相邻表格行，请稍后复制');
    if(!e.clipboardData)return notify('无法访问剪贴板');
    const {top,left,right,height}=selection;
    try{
      const {rows}=call({op:'grid',action:'parse',text:projection(selection)});
      if(!top.heading)rows.shift();
      if(rows.length!==height||!rows[0]||rows[0].length<=right)return notify('选区已变化，请重新选择');
      const table=document.createElement('table'),plain=[];
      for(const row of rows){
        const values=row.slice(left,right+1),tr=table.insertRow();
        for(const value of values)tr.insertCell().textContent=value;
        plain.push(values.map(v=>!v||/["\t]/.test(v)?'"'+v.replaceAll('"','""')+'"':v).join('\t'));
      }
      const text=plain.join('\n');
      e.clipboardData.setData('text/plain',text);
      // A cut may only clear cells after the event has accepted the full
      // text. Some read-only or protected transfers silently ignore writes.
      if(e.type==='cut'&&e.clipboardData.getData('text/plain').replaceAll('\r\n','\n')!==text)
        return notify('未能写入剪贴板，已保留单元格内容');
      try{e.clipboardData.setData('text/html',table.outerHTML)}catch{}
      return true;
    }catch(error){notify(error.message)}
  }
  // Recheck the original bytes, even if a CRLF-only change would leave
  // the normalized text and all rectangle coordinates looking identical.
  function sameSource(store){
    return !state.large||store.text===state.text&&store.pieces.every(p=>
      p.raw===(pageEdits.get(p.page)?.text??p.entry.text));
  }
  function moveRows(item,down){
    const {top,bottom,left,right,store,source,height,head}=item;
    const edge=down?bottom:top,last=store.pieces.at(-1).page===store.total-1;
    const meta=head?flow.cachedContext(head):null;
    const boundary=()=>notify('已到可移动区域边界，请核对相邻数据行');
    if(head&&!meta)return boundary();
    // An adjacent line can be a separator, a partial row at the edge
    // of the I/O window, or even a similar-looking row of another table.
    // Reuse the same parser and ownership checks as cell navigation.
    const other=streamGridPath.locate(source,edge.start,{source:edge.text,col:left,step:down?1:-1},
      {first:!head,last,meta})?.fragmentRow;
    if(other==null||other===edge.blockStart&&edge.blockPage==null)return boundary();
    const start=down?top.start:other;
    let stop=bottom.end;
    if(down){
      if(other!==bottom.end+1)return boundary();
      stop=source.indexOf('\n',other);
      if(stop<0){
        if(!last)return boundary();
        stop=source.length;
      }
    }else if(source.indexOf('\n',other)!==top.start-1)return boundary();
    const value=source.slice(start,stop);
    const plan=call({op:'grid',action:down?'fragmentRowsDown':'fragmentRowsUp',
      row:height,col:right,text:top.header,value});
    const row=start+plan.focus,before=top.start+1,after=row+1;
    if(value!==plan.value)editCommands.record([before,before,'none'],[after,after,'none'],
      ()=>replaceRange(start,stop,plan.value));
    draw(after,after,{fragmentRow:row,col:left,still:true});
  }
  function editRows(action){
    if(!valid()||!ready()||selection.dialog)return;
    if(state.readOnly)return notify('只读模式不能修改表格');
    const item=selection,{store,top,bottom,height,left,right,source}=item;
    if(top.heading)return notify('选区包含表头，请只选择数据行');
    if(item.pending||flow.reading||pendingSave!==null)return notify('正在读取或保存文稿，请稍后重试');
    const stale=()=>{clear();notify('原文已变化，请重新选择表格区域')};
    const end=Math.min(source.length,bottom.end+1);
    if(!sameSource(store)||top.start&&source[top.start-1]!=='\n'||
       (bottom.end===source.length?store.pieces.at(-1).page!==store.total-1:source[bottom.end]!=='\n'))
      return stale();
    let plan;
    try{
      if(action==='Up'||action==='Down')return moveRows(item,action==='Down');
      plan=call({op:'grid',action:'fragmentRows'+action,row:height,col:right,
        text:top.header,value:source.slice(top.start,end)});
    }catch(error){return notify(error.message)}
    if(action!=='Delete'){
      const at=top.start+plan.at,row=top.start+plan.focus;
      // Dense documents keep physical line endings and a BOM outside the
      // LF projection. Each new row is ASCII plus one native separator.
      if(!state.large){
        const ending=fileInfo.ending||fileInfo.newEnding;
        const extra=plan.value.length+(ending==='\r\n'?height:0);
        if(new TextEncoder().encode(serialized()).length+extra>LIMIT)
          return notify('插入后文稿将超过 2 MiB，未修改文稿');
      }
      const before=top.start+1,after=row+1;
      editCommands.record([before,before,'none'],[after,after,'none'],()=>replaceRange(at,at,plan.value));
      draw(after,after,{fragmentRow:row,col:left,still:true});
      return;
    }
    const start=top.start-Number(plan.before);
    if(start<0||top.start+plan.end!==end)return stale();
    // Prefer the following real data row, then the preceding one. Never
    // turn an unrelated paragraph or a repeated heading into a data cell.
    let row=null;
    cells((at,tr)=>{
      if(!tr.rowIndex)return;
      if(at===end)row=start;
      else if(at<top.start&&source.indexOf('\n',at)===top.start-1)row=at;
    });
    const box=item.dialog=document.createElement('dialog');
    box.id='stream-row-confirm';
    box.setAttribute('aria-labelledby','stream-row-question');
    box.innerHTML='<strong id="stream-row-question"></strong><output>整行删除会移除选区以外的列中的数据。可以一次撤销。</output>'+
      '<div><button type="button" autofocus>取消</button><button type="button">确认删除</button></div>';
    box.querySelector('strong').textContent='删除所选的 '+height+' 行、全部 '+plan.width+' 列？';
    const [cancel,accept]=box.querySelectorAll('button');
    function close(){
      box.close();box.remove();item.dialog=null;
      if(selection===item)field.focus({preventScroll:true});
    }
    cancel.onclick=close;
    box.oncancel=e=>{e.preventDefault();close()};
    box.onkeydown=e=>e.stopPropagation();
    accept.onclick=()=>{
      if(selection!==item||!box.open)return;
      close();
      if(!valid()||!ready()||state.readOnly||flow.reading||pendingSave!==null||
         source!==state.text||!sameSource(store))return stale();
      const before=top.start+1,after=row==null?start:row+1;
      editCommands.record([before,before,'none'],[after,after,'none'],()=>replaceRange(start,end,''));
      if(row==null)draw();
      else draw(after,after,{fragmentRow:row,col:left,still:true});
    };
    document.body.append(box);box.showModal();
  }
  function paste(e){
    e.preventDefault();e.stopPropagation();
    if(state.readOnly)return notify('只读模式不能粘贴');
    if(document.activeElement!==field||!valid()||!ready())return;
    if(selection.pending||flow.reading)return notify('正在读取表格，请稍后重新粘贴');
    const clip=e.clipboardData;
    if(!clip||!Array.from(clip.types).includes('text/plain'))return notify('请粘贴用制表符分隔的纯文本');
    const value=clip.getData('text/plain');
    if(!value)return notify('剪贴板中没有表格数据');
    if(value.length>256*1024)return notify('每次最多粘贴 256 KiB 的表格数据');
    replaceCells(value);
  }
  function clearCells(cut){
    if(!valid()||!ready()||selection.dialog||cut&&document.activeElement!==field)return;
    if(state.readOnly)return notify('只读模式不能修改表格');
    const {top,height,left,right}=selection;
    if(top.heading)return notify('选区包含表头，请只选择数据行');
    if(selection.pending||flow.reading||pendingSave!==null)return notify('正在读取或保存文稿，请稍后重试');
    // Use the same quoted empty-cell representation as rectangle copy.
    // The Markdown writer preserves all unselected cells and delimiters.
    const row=Array(right-left+1).fill('""').join('\t');
    replaceCells(Array(height).fill(row).join('\n'),cut);
  }
  function replaceCells(value,cut){
    const {store,top,bottom,left,right,height}=selection;
    if(!sameSource(store)){
      clear();return notify('原文已变化，请重新选择表格区域');
    }
    try{
      const plan=call({op:'grid',action:'fragmentPaste',row:top.heading?0:1,col:left,
        text:projection(selection),value});
      if(plan.width!==right-left+1||plan.height!==height)return notify('粘贴的行列数需要与矩形选区一致');
      const prior=state.text.slice(top.start,bottom.end);
      if(!streamCellPaste.fits(prior,plan.value))return notify('粘贴后文稿将超过 2 MiB，未修改文稿');
      if(cut&&!copy(cut))return;
      if(plan.value===prior)return notify('选区内容没有变化');
      // A single streamEdit preserves the exact intervening line endings
      // and records every touched physical page in one undo transaction.
      const at=top.start+1;
      editCommands.record([at,at,'none'],[at,at,'none'],()=>replaceRange(top.start,bottom.end,plan.value));
      draw(at,at,{fragmentRow:top.start,col:left,still:true});
    }catch(error){notify(error.message)}
  }
  function down(e){
    if(e.button||e.ctrlKey||e.metaKey||!ready())return;
    const extendFromHere=e.shiftKey&&valid();
    if(!extendFromHere&&!e.altKey)return;
    const cell=e.target.closest('.table-fragment :is(th,td)');
    if(!cell)return;
    e.preventDefault();e.stopImmediatePropagation();
    // Consume the eventual click even when a heading or an oversized
    // rectangle is rejected, so it cannot activate an unrelated cell.
    drag=e.pointerId;
    const edge=hit(cell);
    if(!edge)return notify('请选择真实表头或数据行');
    if(extendFromHere&&!same(selection.anchor,edge))return notify('只能在同一张表格内扩选');
    if(extendFromHere)extend(edge);else begin(cell);
  }
  function move(e){
    if(drag!==e.pointerId||!valid()||!ready())return;
    const edge=hit(document.elementFromPoint(e.clientX,e.clientY));
    if(!edge||selection.edge.start===edge.start&&selection.edge.col===edge.col)return;
    extend(edge);
  }
  function up(e){
    if(drag!==e.pointerId)return;
    move(e);drag=null;
    suppress=true;setTimeout(()=>{suppress=false},0);
  }
  function key(e){
    if(e.isComposing||e.keyCode===229||!ready()||selection?.dialog)return;
    // A filter temporarily owns the keyboard while the rectangle remains
    // visible. Its shortcuts must not move or delete the selected rows.
    if(selection&&macSidebar.contains(e.target))return;
    if(selection&&e.target===field&&e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&
       (e.key==='ArrowUp'||e.key==='ArrowDown')){
      e.preventDefault();e.stopPropagation();
      if(!e.repeat)editRows(e.key==='ArrowUp'?'Up':'Down');
      return;
    }
    if(selection&&e.target===field&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&!e.shiftKey&&
       (e.key==='Backspace'||e.key==='Delete')){
      e.preventDefault();e.stopPropagation();
      if(!e.repeat)clearCells();
      return;
    }
    if(selection&&!e.altKey&&(e.ctrlKey||e.metaKey)&&(e.key==='Enter'||e.shiftKey&&e.key==='Backspace')){
      e.preventDefault();e.stopPropagation();
      if(!e.repeat)editRows(e.key==='Backspace'?'Delete':e.shiftKey?'Before':'After');
      return;
    }
    if(e.key==='Escape'&&valid()){
      const {restore,snapshot}=selection;
      e.preventDefault();e.stopPropagation();clear();
      if(restore?.isConnected)restore.focus({preventScroll:true});
      else if(snapshot)streamGridPath.restore(snapshot);
      return;
    }
    if(!e.shiftKey||e.ctrlKey||e.metaKey||!/^Arrow(Up|Down|Left|Right)$/.test(e.key))return;
    if(!valid()&&e.altKey&&e.target===active?.fragmentCell?.input)begin(e.target);
    if(!valid())return;
    e.preventDefault();e.stopPropagation();
    step(e.key,true);
  }
  function step(key,cold){
    const {edge}=selection;
    const col=edge.col+(key==='ArrowLeft'?-1:key==='ArrowRight'?1:0);
    const vertical=key==='ArrowDown'?1:key==='ArrowUp'?-1:0;
    let next,distance=Infinity;
    cells((start,row)=>{
      if(!row.cells[col])return;
      const d=start-edge.start;
      if(Math.sign(d)===vertical&&Math.abs(d)<distance){next=row.cells[col];distance=Math.abs(d)}
    });
    const destination=next&&hit(next);
    const {store}=selection;
    if(!destination&&vertical===1&&cold&&state.large&&state.text.length-edge.end<8192&&
      store.pieces.length<3&&store.pieces.at(-1).page+1<store.total){
      clearTimeout(selection.pending);
      selection.pending=setTimeout(()=>{
        clear();notify('未能及时读取相邻表格行，请重新选择');
      },5000);
      flow.schedule();
      return;
    }
    if(!destination)return notify('已到当前可选区域边界');
    // An actively edited fragment may be retained far outside the
    // viewport. Never let a single arrow jump across unmounted rows.
    if(vertical){
      const [a,b]=vertical>0?[edge,destination]:[destination,edge];
      const adjacent=a.heading?state.text.indexOf('\n',a.end+1)+1:a.end+1;
      if(adjacent!==b.start)return notify('已到当前可选区域边界');
    }
    extend(destination);
    next.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  hooks.start.push(()=>{
    field=document.createElement('input');field.id='stream-grid-selection';
    field.value='\u2060';field.setAttribute('aria-label','长表矩形选区');
    hint=document.createElement('div');hint.id='stream-grid-hint';hint.setAttribute('role','status');
    field.addEventListener('copy',copy);
    field.addEventListener('paste',paste);
    field.addEventListener('cut',e=>{
      if(e.defaultPrevented)return;
      e.preventDefault();e.stopPropagation();
      clearCells(e);
    });
    // WebKit does not offer Paste on a readonly field. Never accept
    // ordinary input into this clipboard focus target.
    field.addEventListener('beforeinput',e=>e.preventDefault());
    field.addEventListener('input',()=>{field.value='\u2060';field.select()});
    document.addEventListener('keydown',key,true);
    document.addEventListener('pointerdown',e=>{
      if(selection&&macSidebar.contains(e.target))return;
      if(hint.contains(e.target)||selection?.dialog?.contains(e.target))return;
      if(selection&&!e.target.closest('#syntax-notice')&&(!e.shiftKey||!paper.contains(e.target)))clear();
    },true);
    paper.addEventListener('pointerdown',down,true);
    document.addEventListener('pointermove',move,true);
    document.addEventListener('pointerup',up,true);
    document.addEventListener('pointercancel',()=>{if(drag!=null){drag=null;clear()}},true);
    paper.addEventListener('click',e=>{
      if(suppress||e.altKey&&e.target.closest('.table-fragment')){e.preventDefault();e.stopImmediatePropagation()}
    },true);
    document.addEventListener('focusin',e=>{
      if(selection&&macSidebar.contains(e.target))return;
      if(selection&&e.target!==field&&!hint.contains(e.target)&&!selection.dialog?.contains(e.target))clear();
    },true);
    pageReset.push(clear);pageChanged.push(clear);hooks.changes.push(clear);
  });
  return {begin,paint,clear,hit,same,get current(){return selection}};
})();
