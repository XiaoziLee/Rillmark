// Two adjacent expressions share a click boundary. A CSS sibling selector
// alone also matches expressions separated by plain text, including CJK.
hooks.mount.push((node,block)=>{
  if(block.kind!=='table'||!block.html.includes('</math><math'))return;
  // The source locator checks each MathML subtree byte for byte.
  // Wrap from the end to preserve adjacency in runs of three or more.
  for(const next of [...node.querySelectorAll('math + math')].reverse()){
    if(next.previousSibling?.localName!=='math')continue;
    const wrap=document.createElement('span');
    wrap.className='grid-next-math';
    next.before(wrap);wrap.append(next);
  }
});

// A cell input contains decoded pipes and no Markdown padding. Locate the
// closing delimiter by parsing a copy with that one character changed. The
// original table and undo history are untouched, even for repeated formulas.
function gridFormulaCaret(source, offset, row, col, value) {
  if (!value || !Number.isInteger(offset) || offset < 0 ||
      !(source[offset] === '$' || source.startsWith('\\)', offset))) return;
  const text = source.slice(0, offset) + '.' + source.slice(offset + 1);
  const probe = call({op:'grid', action:'parse', text}).rows[row]?.[col];
  if (probe?.length !== value.length) return;
  for (let i = 0; i < value.length; i++) {
    if (probe[i] !== value[i]) return i;
  }
}

function gridSizeForm(title,submit){
  const dialog = document.createElement('dialog');
  dialog.className = 'resize-grid';
  dialog.setAttribute('aria-label',title);
  dialog.innerHTML = '<form><strong></strong><div><label>行数（含表头）<input name="height" type="number" min="1" required></label><label>列数<input name="width" type="number" min="1" required></label></div><p role="status"></p><div><button type="button">取消</button><button type="submit"></button></div></form>';
  const form = dialog.firstChild, msg = form.querySelector('p');
  const [rows,cols] = form.querySelectorAll('input');
  const [cancel,ok] = form.querySelectorAll('button');
  form.querySelector('strong').textContent=title;
  ok.textContent=submit;
  return {dialog,form,msg,rows,cols,cancel,ok};
}

// One editor per active table. Only the Rust side reads or writes Markdown.
function openGrid(host, source, initialRow, initialCol = 0, initialOffset, macCell, macEdge) {
  const maxCells = 5000;
  // parse also returns a canonical form for creating new tables. Keep the
  // exact current Markdown as the base of the next in-place cell edit.
  let data = {...call({ op: 'grid', action: 'parse', text: source }), source};
  let row = Number.isSafeInteger(initialRow) ? Math.max(0, initialRow) : 1;
  if(desktop&&window.__rillMac===true&&initialRow===undefined&&
      data.rows.every(cells=>cells.every(value=>!value)))row=0;
  let col = Number.isSafeInteger(initialCol) ? Math.max(0, initialCol) : 0;
  if(macEdge){
    row=macEdge==='last'?data.rows.length-1:0;
    col=macEdge==='last'?data.align.length-1:0;
  }
  if (data.rows.length * data.align.length > maxCells) {
    throw new Error('表格过大，请切换到源码模式编辑');
  }

  const root = document.createElement('div');
  root.className = 'grid-editor';
  root.contentEditable = 'false';
  const bar = document.createElement('div');
  bar.className = 'grid-bar';
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', '表格操作');
  const size = document.createElement('button');
  size.type = 'button';
  size.setAttribute('aria-label','调整表格尺寸');
  size.onclick = resizeTable;
  size.className = 'grid-size';
  bar.append(size);
  // The containing block also handles clicks to enter editing mode.
  bar.addEventListener('click', event => event.stopPropagation());
  function group(label) {
    const el = document.createElement('span');
    el.className = 'grid-tools';
    el.textContent = label;
    bar.append(el);
    return el;
  }
  function tool(parent, label, title, action, dr = 0, dc = 0, value = '') {
    const el = document.createElement('button');
    el.type = 'button';
    el.textContent = label;
    el.title = title;
    el.setAttribute('aria-label', title);
    el.addEventListener('click', () => {
      if (!apply(action, value)) return focusCell(row, col);
      row += dr;
      col += dc;
      draw();
    });
    parent.append(el);
    return el;
  }
  const rows = group('行');
  const addRow = tool(rows, '＋', '在下方插入行', 'row', 1);
  addRow.title+=' (⌘↵ / Ctrl+Enter)';
  const delRow = tool(rows, '−', '删除当前行', 'delRow');
  delRow.title+=' (⌘⇧⌫ / Ctrl+Shift+Backspace)';
  const up = tool(rows, '↑', '上移当前行', 'up', -1);
  const down = tool(rows, '↓', '下移当前行', 'down', 1);
  const cols = group('列');
  tool(cols, '＋', '在右侧插入列', 'column', 0, 1);
  const delCol = tool(cols, '−', '删除当前列', 'delColumn');
  const left = tool(cols, '←', '左移当前列', 'left', 0, -1);
  const right = tool(cols, '→', '右移当前列', 'right', 0, 1);
  const align = group('');
  const alignments = ['none', 'left', 'center', 'right'].map((name, i) => {
    const el = tool(align, i === 0 ? '默认' : '', ['默认对齐', '左对齐', '居中对齐', '右对齐'][i],
                    'align', 0, 0, name);
    el.dataset.align = name;
    return el;
  });
  const done = document.createElement('button');
  done.type = 'button';
  done.className = 'grid-done';
  done.textContent = '完成';
  done.title = '完成编辑 (Esc) · 到下一段 (⌘⇧↵ / Ctrl+Shift+Enter)';
  done.addEventListener('click', () => finish(false));
  bar.append(done);

  const scroll = document.createElement('div');
  scroll.className = 'grid-scroll';
  const table = document.createElement('table');
  table.setAttribute('aria-label', '编辑表格');
  scroll.append(table);
  root.append(bar, scroll);

  // An explicit cancel can put focus back immediately. The queued close
  // event must never change a selection made in a different cell.
  function cellDismissal(dialog,input){
    const range=[input.selectionStart,input.selectionEnd,input.selectionDirection];
    function dismiss(){
      if(!dialog.open)return;
      dialog.close();dialog.remove();
      if(input.isConnected&&!document.querySelector('dialog[open]')){
        input.focus({preventScroll:true});
        input.setSelectionRange(...range);
      }
    }
    dialog.onclose=()=>dialog.remove();
    dialog.oncancel=e=>{e.preventDefault();dismiss()};
    return dismiss;
  }

  function resizeTable() {
    const {dialog,form,msg,rows,cols,cancel,ok}=gridSizeForm('调整表格尺寸','应用');
    rows.value = data.rows.length;
    cols.value = data.align.length;
    const picker=macResize?.(dialog,rows,cols,update);
    function update() {
      const h=rows.valueAsNumber, w=cols.valueAsNumber;
      picker?.sync();
      ok.disabled=!(h>0 && w>0 && h*w<=maxCells && Number.isInteger(h) && Number.isInteger(w));
      if(ok.disabled){msg.textContent='请输入正整数，最多 '+maxCells+' 格';return}
      let lost=0;
      data.rows.forEach((values,r)=>values.forEach((s,c)=>{if(s && (r>=h || c>=w))lost++}));
      msg.textContent=lost?'将移除 '+lost+' 个有内容的单元格':'共 '+h*w+' 格';
      ok.textContent=lost?'确认裁剪':'应用';
      ok.classList.toggle('crop',lost>0);
    }
    form.oninput=update;
    cancel.onclick=cellDismissal(dialog,table.rows[row].cells[col].firstElementChild);
    form.onsubmit=e=>{
      e.preventDefault();
      update();
      if(ok.disabled || !root.isConnected || picker&&!picker.ready())return;
      if(!apply('resize',ok.classList.contains('crop')?'confirm':'',rows.valueAsNumber,cols.valueAsNumber))return;
      row=Math.min(row,data.rows.length-1);col=Math.min(col,data.align.length-1);
      dialog.close();dialog.remove();
      draw();
      picker?.restore();
    };
    update();
    document.body.append(dialog);
    dialog.showModal();
    picker?.position();
    rows.select();
  }

  function apply(action, value = '', r = row, c = col, input, edit) {
    try {
      const command=action==='set'?'setCell':action==='paste'?'pasteCells':action;
      const next = call({ op: 'grid', action:command, text: data.source, row:r, col:c, value });
      if (next.rows.length * next.align.length > maxCells) {
        throw new Error('表格过大，请切换到源码模式编辑');
      }
      if(next.source!==data.source){
        const write=typing=>replaceActive(next.source,typing);
        if(input)macGridHistory.record(input,active.start,data.source,row,data.rows[row][col],write,edit);
        else write();
      }
      data = next;
      return true;
    } catch (error) {
      notify(error.message);
      return false;
    }
  }

  function focusCell(r, c, caret, select=false) {
    const target = table.rows[r].cells[c].firstElementChild;
    target.focus({preventScroll: true});
    const pos = caret ?? target.value.length;
    target.setSelectionRange(select?0:pos, pos);
    if(macCell)macGridAnchor(target,scroll,macCell);
    else target.scrollIntoView({block: 'nearest', inline: 'nearest'});
  }

  function draw(caret) {
    clearSelection();
    size.textContent = data.rows.length + ' × ' + data.align.length;
    size.title = '调整表格尺寸 · 行数（含表头）× 列数';
    const head = document.createElement('thead');
    const body = document.createElement('tbody');
    const reading=macResize?(macCell?.table??macGridReading(data.source)):null;
    data.rows.forEach((values, r) => {
      const tr = (r === 0 ? head : body).insertRow();
      values.forEach((text, c) => {
        const cell = document.createElement(r === 0 ? 'th' : 'td');
        if (r === 0) cell.scope = 'col';
        const input=macResize?macGridLines.create(text):document.createElement('input');
        if(!macResize)input.value=text;
        input.dataset.row = r;
        input.dataset.col = c;
        input.autocomplete = 'off';
        input.setAttribute('aria-label', (r === 0 ? '表头' : '数据第 ' + r + ' 行') + '，第 ' + (c + 1) + ' 列');
        input.style.textAlign = data.align[c] === 'none' ? 'start' : data.align[c];
        cell.append(input);
        if(macResize)macCellFace(cell,input,reading?.rows[r]?.cells[c]);
        if(r===0&&values.length>1)grip(cell,'column',c);
        if(r>0&&c===0&&data.rows.length>2)grip(cell,'row',r);
        tr.append(cell);
      });
    });
    table.replaceChildren(head, body);
    focusCell(Math.min(row, data.rows.length - 1), Math.min(col, data.align.length - 1), caret);
  }

  let selectedRow=null;
  function clearSelection(){
    selectedRow?.removeAttribute('aria-selected');selectedRow=null;
  }
  function selectCells(wholeRow){
    if(composing)return;
    clearSelection();
    const input=table.rows[row].cells[col].firstElementChild;
    input.select();
    if(wholeRow){
      selectedRow=table.rows[row];selectedRow.setAttribute('aria-selected','true');
    }
  }
  root.addEventListener('select-grid-row',()=>selectCells(true));
  root.addEventListener('select-grid-cell',()=>selectCells(false));
  table.addEventListener('pointerdown',clearSelection);
  table.addEventListener('beforeinput',clearSelection);
  table.addEventListener('focusout',clearSelection);
  function canEditSelectedRow(event){
    return selectedRow?.isConnected&&selectedRow===table.rows[row]&&
      document.activeElement===event.target&&!composing&&!state.readOnly&&!pageBusy&&!switching;
  }
  // Clearing values leaves the selected row and column alignment in place.
  // Rust applies the full range as a single undoable edit.
  function clearRowValues(){
    const values=data.rows[row];
    if(!values.some(Boolean)){clearSelection();return}
    if(apply('paste','\t'.repeat(values.length-1),row,0))draw();
  }
  function transferRow(event){
    if(!selectedRow?.isConnected||event.defaultPrevented)return;
    const cut=event.type==='cut';
    event.preventDefault();
    if(cut&&!canEditSelectedRow(event))return;
    if(!event.clipboardData)return notify('无法访问剪贴板');
    const values=data.rows[selectedRow.rowIndex];
    const clip=document.createElement('table'),tr=clip.insertRow();
    for(const value of values)tr.insertCell().textContent=value;
    // The TSV parser treats a leading quote as a field delimiter and a
    // literal tab as another column. A lone plain cell pastes as text.
    const plain=values.length===1&&!values[0].includes('\t')?values[0]:
      values.map(v=>/["\t]/.test(v)?'"'+v.replaceAll('"','""')+'"':v).join('\t');
    try{
      event.clipboardData.setData('text/plain',plain);
      try{event.clipboardData.setData('text/html',clip.outerHTML)}catch{}
      if(!cut||!values.some(Boolean))return;
      if(event.clipboardData.getData('text/plain')!==plain)
        return notify('剪贴板未收到完整行，已保留单元格内容');
    }catch{return notify('复制失败，已保留单元格内容')}
    clearRowValues();
  }
  table.addEventListener('copy',transferRow);
  table.addEventListener('cut',transferRow);

  table.addEventListener('focusin', event => {
    row = Number(event.target.dataset.row);
    col = Number(event.target.dataset.col);
    delRow.disabled = row === 0;
    delCol.disabled = data.align.length === 1;
    up.disabled = row <= 1;
    down.disabled = row === 0 || row === data.rows.length - 1;
    left.disabled = col === 0;
    right.disabled = col === data.align.length - 1;
    for (const el of alignments) {
      el.setAttribute('aria-pressed', String(el.dataset.align === data.align[col]));
    }
  });

  // Keep the input node and native caret alive while the IME owns the text.
  // Composition completion may also be followed by an identical input event.
  let composing = false;
  function sync(input) {
    const old=data.rows[row][col];
    if(macResize){
      if(macGridLines.fresh(input,old))return;
      macGridFormat.complete(input);
      apply('set',macGridLines.change(input),row,col,input);
      macGridLines.update(input,data.rows[row][col]);
      return;
    }
    if(input.value!==old&&!apply('set',input.value,row,col,input))input.value=old;
  }
  table.addEventListener('compositionstart', () => { composing = true; });
  table.addEventListener('compositionend', event => {
    composing = false;
    sync(event.target);
  });
  table.addEventListener('input', event => {
    if (!composing && !event.isComposing) sync(event.target);
  });

  table.addEventListener('paste', event => {
    if (composing || !event.clipboardData || event.clipboardData.files.length) return;
    const tsv = event.clipboardData.getData('text/plain');
    if (!/[\t\n\r]/.test(tsv)) return;
    event.preventDefault();
    const whole=selectedRow?.isConnected;
    if(whole&&!canEditSelectedRow(event))return;
    // The highlight names the complete row. Keep the focus column, but
    // anchor a rectangular paste at its left edge.
    if (apply('paste', tsv, row, whole?0:col)) draw();
  });

  // Move only on release. A pointer cancellation or Escape leaves the
  // source untouched, including if a virtual table has been unmounted.
  let drag=null;
  function grip(cell,axis,index){
    const handle=document.createElement('span');
    handle.className='grid-grip grid-'+axis;
    handle.title=axis==='column'?'拖动交换列':'拖动交换数据行';
    handle.setAttribute('aria-hidden','true');
    handle.onpointerdown=event=>{
      if(event.button!==0||drag||composing)return;
      event.preventDefault();event.stopPropagation();
      drag={axis,index,id:event.pointerId,handle};
      handle.setPointerCapture(event.pointerId);
      root.classList.add('grid-dragging');
    };
    handle.onpointermove=moveGrip;
    handle.onlostpointercapture=cancelGrip;
    handle.onpointercancel=cancelGrip;
    handle.onpointerup=event=>{
      if(!drag||drag.id!==event.pointerId)return;
      moveGrip(event);
      const target=drag.target;
      cancelGrip();
      if(!root.isConnected||!target)return;
      const dest=axis==='column'?target.cellIndex:target.parentElement.rowIndex;
      if(index===dest)return;
      if(axis==='column'){
        if(!apply('swapColumn',String(dest),row,index))return;
        col=dest;
      }else{
        if(!apply('swapRow',String(dest),index,col))return;
        row=dest;
      }
      draw();
    };
    cell.append(handle);
  }
  function cancelGrip(){
    if(!drag)return;
    const {handle,id,target}=drag;
    drag=null;
    if(handle.hasPointerCapture(id))handle.releasePointerCapture(id);
    target?.classList.remove('grid-drop');
    root.classList.remove('grid-dragging');
  }
  function moveGrip(event){
    if(!drag||drag.id!==event.pointerId)return;
    const {clientX:x,clientY:y}=event,bounds=scroll.getBoundingClientRect();
    const horizontal=drag.axis==='column';
    if(horizontal&&x>bounds.left&&x<bounds.right){
      if(x>bounds.right-18)scroll.scrollLeft+=12;
      if(x<bounds.left+18)scroll.scrollLeft-=12;
    }
    const hit=document.elementFromPoint(x,y)?.closest('th,td');
    let target;
    if(hit&&hit.closest('table')===table&&hit.isConnected){
      if(horizontal)target=table.rows[0].cells[hit.cellIndex];
      else if(hit.parentElement.rowIndex>0)target=hit.parentElement.cells[0];
    }
    if(drag.target===target)return;
    drag.target?.classList.remove('grid-drop');
    drag.target=target;target?.classList.add('grid-drop');
  }
  root.addEventListener('keydown',e=>{
    if(drag&&e.key==='Escape'){
      e.preventDefault();e.stopPropagation();cancelGrip();
    }
  },true);

  function showMenu(event,input){
    if(composing||!input?.matches(':is(input,textarea.mac-grid-lines)[data-row]'))return;
    event.preventDefault();event.stopPropagation();
    input.focus({preventScroll:true});
    const r=+input.dataset.row,c=+input.dataset.col;
    const dialog=document.createElement('dialog');
    dialog.className='grid-menu';dialog.setAttribute('aria-label','单元格操作');
    function item(label,action,dr=0,dc=0,disabled=false,value=''){
      const el=document.createElement('button');
      el.textContent=label;el.type='button';el.disabled=disabled;
      el.onclick=()=>{
        dialog.close();dialog.remove();
        if(!root.isConnected||!apply(action,value,r,c))return;
        row=r+dr;col=c+dc;draw();
      };
      dialog.append(el);
      return el;
    }
    function section(){dialog.append(document.createElement('hr'))}
    item('在上方插入行','rowBefore',0,0,r===0);
    item('在下方插入行','row',1);
    item('删除当前行','delRow',0,0,r===0);
    section();
    item('在左侧插入列','columnBefore');
    item('在右侧插入列','column',0,1);
    item('删除当前列','delColumn',0,0,data.align.length===1);
    section();
    ['默认对齐','左对齐','居中对齐','右对齐'].forEach((label,i)=>{
      const value=['none','left','center','right'][i];
      item(label,'align',0,0,false,value).setAttribute('aria-pressed',String(data.align[c]===value));
    });
    if(macResize){
      const range=[input.selectionStart,input.selectionEnd,input.selectionDirection],value=input.value;
      section();
      const button=document.createElement('button');
      button.textContent='插入行内公式';button.type='button';
      button.onclick=()=>{
        dialog.close();dialog.remove();
        if(!macGridHistory.owns(input)||!input.isConnected||input.value!==value)return;
        input.focus({preventScroll:true});
        input.setSelectionRange(...range);
        executeEditorCommand('inlineMath');
      };
      dialog.append(button);
    }
    dialog.onkeydown=e=>{
      if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return;
      e.preventDefault();
      const options=[...dialog.querySelectorAll('button:enabled')],n=options.length;
      const next=options.indexOf(document.activeElement)+(e.key==='ArrowUp'?-1:1);
      options[e.key==='Home'?0:e.key==='End'?n-1:(next+n)%n].focus();
    };
    const dismiss=cellDismissal(dialog,input);
    dialog.onpointerdown=e=>{if(e.target===dialog)dismiss()};
    root.append(dialog);dialog.showModal();
    const cell=input.getBoundingClientRect();
    const x=event.clientX||cell.left,y=event.clientY||cell.bottom;
    dialog.style.left=Math.max(6,Math.min(innerWidth-dialog.offsetWidth-6,x))+'px';
    dialog.style.top=Math.max(6,Math.min(innerHeight-dialog.offsetHeight-6,y))+'px';
  }
  table.addEventListener('contextmenu',e=>showMenu(e,e.target));
  table.addEventListener('keydown', event => {
    if (composing || event.isComposing || event.keyCode === 229) return;
    const key = event.key;
    if((key==='F10'&&event.shiftKey)||key==='ContextMenu')return showMenu(event,event.target);
    const mod=event.ctrlKey||event.metaKey;
    if(mod&&!event.altKey&&!event.shiftKey&&['e','l'].includes(key.toLowerCase())){
      event.preventDefault();event.stopPropagation();
      selectCells(key.toLowerCase()==='l');return;
    }
    if(selectedRow&&!mod&&!event.altKey&&!event.shiftKey&&(key==='Delete'||key==='Backspace')){
      event.preventDefault();event.stopPropagation();
      if(!event.repeat&&canEditSelectedRow(event))clearRowValues();
      return;
    }
    if(selectedRow&&!['Control','Meta','Shift','Alt'].includes(key)&&!(mod&&['c','x','v'].includes(key.toLowerCase()))){
      clearSelection();
      if(key==='Escape'){
        event.preventDefault();event.stopPropagation();
        event.target.setSelectionRange(0,0);return;
      }
    }
    if(mod&&event.shiftKey&&!event.altKey&&key==='Backspace'){
      event.preventDefault();event.stopPropagation();
      if(!event.repeat)delRow.click();
      return;
    }
    const arrow=macResize&&macGridArrow(event,row,col,data.align.length);
    if(arrow){
      const input=event.target;
      if(drag||input!==table.rows[row]?.cells[col]?.firstElementChild||
         !macGridLines.fresh(input,data.rows[row][col])||state.text.slice(active.start,active.end)!==data.source)return;
      const {row:r,col:c,direction,vertical}=arrow;
      const outside=r<0||r>=data.rows.length;
      if(outside&&!vertical)return;
      event.preventDefault();event.stopPropagation();
      if(outside)return macGridBoundary(direction<0,input);
      // Enter at the near edge of the next cell, even after crossing
      // a short row or a cell whose Markdown is hidden while reading.
      return focusCell(r,c,direction<0?data.rows[r][c].length:0);
    }
    if (!['Enter', 'Escape', 'Tab'].includes(key)) return;
    if (key === 'Tab' && (event.ctrlKey || event.metaKey || event.altKey)) return;
    const macMove=macResize&&!mod&&!event.altKey&&(key==='Tab'||key==='Enter');
    if(macMove&&(drag||!macGridCanMove(event)||
       event.target!==table.rows[row]?.cells[col]?.firstElementChild||
       !macGridLines.fresh(event.target,data.rows[row][col])||state.text.slice(active.start,active.end)!==data.source))return;
    if (key === 'Tab' && macInlineTab.cell(event)) return;
    // Allow Shift+Tab from the first cell to reach the toolbar.
    if (key === 'Tab' && event.shiftKey && row === 0 && col === 0) return;
    event.preventDefault();
    event.stopPropagation();
    if (key === 'Escape') return finish(false);
    if(macMove&&key==='Enter'&&event.shiftKey){
      const input=event.target,edit=macGridLines.insert(input);
      macGridHistory.remember(input);
      if(apply('set',edit.raw,row,col,input,edit))draw(edit.selection[0]);
      return;
    }
    if(key==='Enter'&&mod){
      if(event.shiftKey)return finish(true);
      if(!event.repeat)addRow.click();
      return;
    }
    const width = data.align.length;
    const step = (key === 'Enter' ? width : 1) * (event.shiftKey ? -1 : 1);
    const index = row * width + col + step;
    if (index < 0) return;
    const r = Math.floor(index / width), c = index % width;
    if (r < data.rows.length) {
      focusCell(r,c,undefined,!!macMove);
    } else if(macMove&&key==='Enter'){
      macGridBoundary(false,event.target);
    } else if (apply('row')) {
      row = r;
      col = c;
      draw();
    }
  });

  host.replaceChildren(root);
  let macResize;
  if(window.__rillMac===true&&desktop){
    active.cellEdit=(input,edit)=>{
      if(composing||drag||selectedRow?.isConnected||input!==table.rows[row]?.cells[col]?.firstElementChild||
         !macGridLines.fresh(input,data.rows[row][col])||state.text.slice(active.start,active.end)!==data.source)return false;
      macGridHistory.remember(input);
      if(!apply('set',edit.raw,row,col,input,edit))return false;
      if(input.localName==='input'&&edit.value!==edit.raw){
        draw(edit.selection[0]);
        input=table.rows[row].cells[col].firstElementChild;
      }else macGridLines.update(input,edit.raw);
      input.setSelectionRange(...edit.selection);
      return true;
    };
    macResize=compactMacGrid({root,host,bar,rows,cols,alignments,size,done,table,cellDismissal,
      currentCell:()=>table.rows[row].cells[col].firstElementChild,
      source:()=>data.source,marked:()=>composing});
  }
  const value=data.rows[row]?.[col];
  const caret=macEdge==='first'?0:gridFormulaCaret(source, initialOffset, row, col, value);
  const point=caret!=null&&macResize?macGridLines.position(value,caret):caret;
  const range=macResize&&macCell&&(point==null||macCell.node?.localName==='math')?
    macGridPick(macCell,value):null;
  draw(point??range?.[1]);
  if(range&&range[0]<range[1]&&(point==null||point===range[1]))
    table.rows[row].cells[col].firstElementChild.setSelectionRange(...range);
  macCell=null;
}
