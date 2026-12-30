// One line terminator closes the last table row. Only a second
// newline supplies a paragraph of its own at the end of the document.
function macFinalGrid(items,pos,edge){
  const last=items.at(-1);
  if(edge==='last'&&pos===state.text.length&&last?.kind==='table'&&
     !sourceFragment(last)&&last.end===pos-1&&state.text[last.end]==='\n')return last;
}
function macGridCanMove(event){
  return !event.defaultPrevented&&event.cancelable&&!state.readOnly&&!switching&&!pageBusy&&
    !streamSelection.current&&event.target===document.activeElement&&macGridHistory.owns(event.target);
}

// Keep native selection and grapheme movement inside the input. Only a
// collapsed caret at the outer edge can cross to the next cell in its row.
function macGridArrow(event,row,col,width){
  const {key,target}=event;
  if(!key.startsWith('Arrow')||event.shiftKey||event.metaKey||event.ctrlKey||event.altKey||
     !macGridCanMove(event))return;
  const vertical=key==='ArrowUp'||key==='ArrowDown';
  const direction=key==='ArrowUp'||key==='ArrowLeft'?-1:1;
  if(vertical&&target.localName==='textarea'&&(direction<0?
     target.value.slice(0,target.selectionStart).includes('\n'):
     target.value.includes('\n',target.selectionEnd)))return;
  if(vertical)return {row:row+direction,col,direction,vertical};
  if(key!=='ArrowLeft'&&key!=='ArrowRight'||target.selectionStart!==target.selectionEnd||
     target.selectionStart!==(direction<0?0:target.value.length))return;
  const index=row*width+col+direction;
  return {row:Math.floor(index/width),col:(index+width)%width,direction,vertical};
}

function macGridBoundary(up,input,line){
  const {block,start}=active;
  const i=blocks.indexOf(block);
  if(i<0)return false;
  if(line){
    if(up?line.start!==block.start||block.gridPart.repeated:
       line.end!==block.end&&state.text.slice(line.end,block.end)!=='\n')return false;
  }else if(block.kind!=='table'||sourceFragment(block))return false;
  const neighbor=state.large||state.dense?flow.adjacent(block,up):blocks[i+(up?-1:1)];
  if(neighbor){
    // A repeated header is inside the same logical table. Leave that
    // move to the physical row lookup, including truncated window edges.
    if(line&&neighbor.kind==='table-fragment'&&
       (!neighbor.gridPart||neighbor.gridPart.blockStart===block.gridPart.blockStart))return false;
    if(!macRule.pick(neighbor)){
      const pos=up?macBlocks.last(neighbor):macBlocks.first(neighbor);
      draw(pos,pos,{left:up,macEdge:up?'last':'first'});
    }
    return true;
  }
  const pos=up?start:line?.end??active.end;
  if(up){
    if(pos!==0||state.large&&flow.store.pieces[0].page!==0)return false;
  }else{
    if(state.large&&flow.store.pieces.at(-1).page!==flow.store.total-1)return false;
    if(state.text.slice(pos)==='\n\n'){
      draw(pos+2);
      return true;
    }
    if(pos!==state.text.length&&state.text.slice(pos)!=='\n')return false;
  }
  // Merely visiting either side of the table must leave the Markdown,
  // recovery draft and undo stack untouched.
  const row=+input.dataset.row,col=+input.dataset.col;
  const at=line?.start??(row?state.text.lastIndexOf('\n',pos-1)+1:start);
  const cell={col,length:input.value.length,
    range:[input.selectionStart,input.selectionEnd,input.selectionDirection]};
  draw(pos,pos,{left:!up,gridGap:{at,cell,leading:up}});
  return true;
}

// The first edit creates the separator and the text in one history entry.
// Keep a terminal newline after the new paragraph, including a lone CRLF.
function writeMacGridGap(owner,value,typing=false){
  const {at,cell,leading}=owner.gridGap;
  const before=[at,at,'none',cell],base=owner.start+(leading?0:2),field=owner.field;
  const after=field.value===value?[base+field.selectionStart,base+field.selectionEnd,field.selectionDirection]:
    [base+value.length,base+value.length,'none'];
  owner.gridGap=null;
  editCommands.record(before,after,()=>replaceActive(leading?value+'\n\n':'\n\n'+value,typing));
  owner.start=owner.block.start=base;
  owner.end=owner.block.end=base+value.length;
}
function macGridGapKeys(event){
  if(!active?.gridGap||event.target!==active.field||event.defaultPrevented||composing||
     event.isComposing||event.keyCode===229||state.raw||state.readOnly||switching||pageBusy)return;
  const {at,cell,leading}=active.gridGap;
  const key=event.key;
  const arrow=key.startsWith('Arrow');
  if(key==='Backspace'||key==='Delete'||arrow){
    if(arrow&&(event.altKey||event.metaKey||event.ctrlKey||event.shiftKey))return;
    event.preventDefault();
    const toward=leading?key==='ArrowDown'||key==='ArrowRight':key==='ArrowUp'||key==='ArrowLeft';
    if(!event.repeat&&(toward||key==='Backspace'||leading&&key==='Delete'))draw(at,at,{historyCell:cell});
  }else if(key==='Enter'&&!event.shiftKey&&!event.altKey){
    event.preventDefault();
    writeMacGridGap(active,'');
    draw(active.start);
  }
}
paper.addEventListener('keydown',macGridGapKeys,true);

// Measure before draw() removes the reading table. These offsets are local
// to a cell, so a repeated label in another row cannot steal the click.
function gridPointerOptions(event,block,cell){
  const opt={row:cell.parentElement.rowIndex,col:cell.cellIndex};
  if(!desktop||window.__rillMac!==true||block.kind!=='table'||
     event.button!==0||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey)return opt;
  opt.macCell={table:cell.closest('table'),scrollLeft:block.node.scrollLeft,top:cell.getBoundingClientRect().top};
  Object.assign(opt.macCell,macGridPoint(event,cell,block));
  return opt;
}

function macGridPoint(event,cell,owner){
  if(cell.querySelector('svg,button,img:not([data-path])'))return;
  const {clientX:x,clientY:y}=event;
  const mixed=cell.querySelector('math,img[data-path],.image-missing');
  if(mixed){
    const hit=document.elementFromPoint(x,y);
    const picture=hit?.closest('img[data-path],.image-missing');
    if(picture&&cell.contains(picture))return {cell,owner,node:picture,picture:true};
    const math=hitMacInline(hit,x,y);
    if(math&&cell.contains(math))return {cell,owner,node:math};
  }
  const hit=document.caretPositionFromPoint?.(x,y)??document.caretRangeFromPoint?.(x,y);
  const node=hit?.offsetNode??hit?.startContainer;
  if(node?.nodeType===3&&cell.contains(node)){
    const offset=hit.offset??hit.startOffset;
    if(mixed||cell.querySelector('br'))return {cell,owner,node,offset};
    const range=document.createRange();
    range.selectNodeContents(cell);
    range.setEnd(node,offset);
    return {text:cell.textContent,at:range.toString().length,after:offset===node.length};
  }
}

// The grid parser has already decoded pipes. Reuse Rust's UTF-16 spans
// for paired formatting, and accept the result only if the complete
// visible text matches. Generated content retains the existing fallback.
function macGridPick({text,at,after,cell,owner,node,offset,picture},value){
  if(cell){
    if(picture){
      // Use the decoded cell, never the caption or the filename as a
      // search key. The same path can occur twice around a line break.
      const slots=cell.querySelectorAll('img[data-path],.image-missing');
      const runs=macGridFormat.runs(value).filter(r=>r.image);
      if(runs.length!==slots.length)return;
      let range;
      for(const [i,slot] of slots.entries()){
        const img=slot.restoreImage??slot,r=runs[i];
        if(img.dataset.path!==r.image.path||img.alt!==r.image.alt)return;
        if(slot===node)range=macPictureRange(value,r).map(n=>macGridLines.position(value,n));
      }
      return range;
    }
    // Map the decoded cell as one inline paragraph. A MathML subtree is
    // one verified source range, even when the same TeX appears twice.
    const block={node:cell,kind:'paragraph',start:owner.start,end:owner.end};
    value=macGridLines.display(value);
    const projection=emojiProjection(value,block);
    for(const run of sourceRuns(block,value,projection)){
      if(run.node!==node)continue;
      if(node.localName==='math'){
        // The start is projected through emoji locations, while end is
        // the exact source offset before the closing delimiter.
        const start=projection?.source(run.body)??run.body;
        if(start<run.end)return [start,run.end];
        return;
      }
      const pos=run.from+offset;
      const caret=projection?.source(pos)??pos;
      return [caret,caret];
    }
    return;
  }
  if(!value||!text||at>text.length)return;
  const source=value.trim(),padding=value.length-value.trimStart().length;
  if(source===text)return [padding+at,padding+at];
  const runs=call({op:'inlineProjection',text:source,inline:state.inline,syntax:syntaxFeatures});
  if(!runs?.length||runs.some(run=>run.glyph||run.tag==='math'))return;
  const hidden=runs.flatMap(r=>[[r.start,r.body],[r.tail,r.end]]).sort((a,b)=>a[0]-b[0]);
  let from=0,plain='',result;
  for(const [start,end] of [...hidden,[source.length,source.length]]){
    const offset=at-plain.length;
    if(offset>=0&&offset<=start-from&&start>from&&(!after||result==null))result=from+offset;
    plain+=source.slice(from,start);
    from=end;
  }
  if(plain===text&&result!=null)return [padding+result,padding+result];
}

hooks.mount.push((node,block)=>{
  if(desktop&&window.__rillMac===true&&block.kind==='table')
    node.classList.add('mac-ordinary-table');
});

// A Tab, a paste or a structural command can create new formatted cells.
// Refresh on a boundary, never on every keystroke. Use Rust-generated
// markup only, with the surrounding document for definitions and macros.
function macGridReading(text,changed=text){
  if(!/[*_\x60~\[<$\\:=^]/.test(changed)||text.length>180000)return;
  const shared=text.includes('[')||state.inline&&text.includes('\\')&&usesMathContext(state.text);
  let block;
  if(shared&&(state.large||state.dense))
    block=streamPreview('table');
  else if(shared&&state.text.length<=180000)
    block=renderDocument().find(b=>b.start===active.start);
  else if(!shared)
    block=call({op:'render',text,inline:state.inline,tags:equationTags})[0];
  if(block?.kind!=='table')return;
  const view=document.createElement('template');
  view.innerHTML=block.html;
  if(block.html.includes('<math'))macMathPhrases(view.content);
  return view.content.querySelector('table');
}

function macFillFace(face,value,original){
  if(!original){
    face.textContent=value;return;
  }
  if(original.querySelector('img:not([src])'))imageView.cell(face,original);
  face.replaceChildren();
  while(original.firstChild)face.append(original.firstChild);
}

// Reuse the already rendered cells to size the table during editing. The
// hidden source input never determines column widths or clips another cell.
// Keep a single interactive layer, including when a cell contains a link.
function macCellFace(cell,input,original){
  const face=document.createElement('span');
  face.className='mac-grid-face';
  face.setAttribute('aria-hidden','true');face.inert=true;
  macFillFace(face,input.value,original);
  cell.style.textAlign=input.style.textAlign;
  if(input.localName==='textarea')cell.style.setProperty('--cell-lines',input.rows);
  cell.append(face);
}

function macGridAnchor(target,scroll,point){
  scroll.scrollLeft=point.scrollLeft;
  const delta=target.parentNode.getBoundingClientRect().top-point.top;
  if(Math.abs(delta)>.5)scrollPane.scrollTop+=delta;
}

// A complete table can reuse the reading surface in any viewport. Only
// ordinary documents provide the surrounding separators for full removal.
// A table fragment has its own editor and never reaches this function.
function compactMacGrid({root,host,bar,rows,cols,alignments,size,done,table,
                         cellDismissal,currentCell,source,marked}){
  const editor=active,file=fileInfo,id=documentId;
  function ready(){
    return editor&&editor===active&&editor.node===host&&root.isConnected&&
      fileInfo===file&&documentId===id&&!state.readOnly&&!state.raw&&
      !composing&&!marked()&&!switching&&!pageBusy&&!pendingSave&&
      state.text.slice(editor.start,editor.end)===source();
  }
  function icon(label,name,path){
    const button=document.createElement('button');
    button.type='button';
    button.setAttribute('aria-label',label);
    button.setAttribute('aria-haspopup','dialog');
    button.className=name;
    button.title=label;
    button.innerHTML='<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+path+'"/></svg>';
    return button;
  }
  host.classList.add('mac-table-edit','mac-ordinary-table');
  let previous;
  table.addEventListener('focusin',e=>{previous=e.target.value});
  table.addEventListener('focusout',e=>{
    const input=e.target;
    if(input.value===previous||!input.isConnected||active!==editor)return;
    const original=macGridReading(source(),macGridLines.raw(input))?.rows[+input.dataset.row]?.cells[+input.dataset.col];
    macFillFace(input.nextElementSibling,input.value,original);
  });
  // The transparent input would otherwise use raw Markdown widths for a
  // click in a still-typeset neighbor. Measure that neighbor before focus
  // moves. Leave range selections, drags and double clicks to WebKit.
  let hit;
  table.addEventListener('pointerdown',event=>{
    hit=null;
    const input=event.target;
    if(!input.matches(':is(input,textarea.mac-grid-lines)[data-row]')||input===document.activeElement||event.button||
       event.altKey||event.metaKey||event.ctrlKey||event.shiftKey||!ready())return;
    const face=input.nextElementSibling;
    if(!face.childElementCount)return;
    input.style.pointerEvents='none';
    face.inert=false;
    try{
      const point=macGridPoint(event,face,editor);
      const range=point&&macGridPick(point,macGridLines.raw(input));
      if(range)hit={input,range};
    }finally{
      input.style.pointerEvents='';face.inert=true;
    }
  });
  table.addEventListener('click',event=>{
    const point=hit;hit=null;
    if(point?.input===event.target&&event.detail===1&&document.activeElement===point.input&&
       point.input.selectionStart===point.input.selectionEnd&&ready())
      point.input.setSelectionRange(...point.range);
  });
  root.classList.add('mac-grid');
  bar.setAttribute('role','toolbar');
  size.setAttribute('aria-haspopup','dialog');
  const extra=icon('更多表格操作','grid-more','M3 8h.1M8 8h.1M13 8h.1');
  const remove=icon('删除表格','grid-remove','M2 4h12M6 4V2h4v2M3.5 4l.7 10h7.6l.7-10M6.4 7v4M9.6 7v4');
  done.setAttribute('aria-label','完成');
  const menu=document.createElement('dialog');
  menu.className='mac-grid-extra';
  menu.setAttribute('aria-label','更多表格操作');
  const reset=alignments[0];
  reset.textContent='恢复默认对齐';
  menu.append(rows,cols,reset);
  done.before(extra);
  if(!state.large&&!state.dense)done.before(remove);
  root.append(menu);

  // Keep the input selected on a pointer click. The click itself still
  // checks ownership, including synthetic clicks during IME composition.
  bar.addEventListener('mousedown',e=>e.preventDefault());
  function guard(e){
    if(!ready()||document.querySelector('dialog[open]')){
      e.preventDefault();e.stopImmediatePropagation();
    }
  }
  bar.addEventListener('pointerdown',guard,true);
  bar.addEventListener('click',guard,true);
  function returnToCell(){
    if(ready())currentCell().focus({preventScroll:true});
  }
  // A full redraw for alignment replaces the input node. Restore its
  // exact range synchronously, before a later click can change cells.
  let range;
  function remember(){
    const input=currentCell();
    range=[input.selectionStart,input.selectionEnd,input.selectionDirection];
  }
  function restore(){
    if(range&&ready())currentCell().setSelectionRange(...range);
    range=null;
  }
  for(const item of alignments){
    item.addEventListener('click',remember,true);
    item.addEventListener('click',restore);
  }
  function cycle(e,group){
    if(e.altKey||e.metaKey||e.ctrlKey||e.isComposing||marked())return;
    const key=e.key;
    if(!['Home','End','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(key))return;
    const options=[...group.querySelectorAll('button:enabled')];
    const next=options.indexOf(e.target)+(['ArrowLeft','ArrowUp'].includes(key)?-1:1);
    e.preventDefault();e.stopPropagation();
    options[key==='Home'?0:key==='End'?options.length-1:(next+options.length)%options.length].focus();
  }
  table.addEventListener('keydown',e=>{
    if(e.defaultPrevented||e.key!=='Tab'||!e.shiftKey||e.altKey||e.metaKey||e.ctrlKey||e.isComposing||
       e.keyCode===229||!ready()||e.target!==table.rows[0].cells[0].firstElementChild)return;
    e.preventDefault();e.stopPropagation();size.focus();
  });
  bar.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!e.isComposing&&!marked()){
      e.preventDefault();e.stopPropagation();returnToCell();
    }else cycle(e,bar);
  });
  extra.onclick=()=>{
    // Reuse the original controls, including the existing row shortcuts.
    // Close before their click handlers redraw and focus the new cell.
    const dismiss=cellDismissal(menu,currentCell());
    // The menu is reused. A queued close event from a previous opening
    // must not remove it after a rapid keyboard reopen.
    menu.onclose=null;
    menu.onpointerdown=e=>{if(e.target===menu)dismiss()};
    root.append(menu);menu.showModal();
    position(menu,extra);
  };
  menu.onkeydown=e=>cycle(e,menu);
  menu.addEventListener('click',e=>{
    if(!e.target.closest('button'))return;
    if(!ready()){e.stopImmediatePropagation();return}
    if(menu.open)menu.close();
  },true);
  remove.onclick=()=>{
    if(state.large||state.dense)return;
    const dialog=document.createElement('dialog');
    dialog.className='mac-grid-delete';
    dialog.setAttribute('aria-label','删除整张表格');
    dialog.innerHTML='<strong>删除整张表格？</strong><p></p><div><button type="button">取消</button><button type="button">删除表格</button></div>';
    const [cancel,ok]=dialog.querySelectorAll('button');
    const {start,end}=editor,original=state.text;
    dialog.querySelector('p').textContent='将移除 '+table.rows.length+' 行（含表头）和 '+
      table.rows[0].cells.length+' 列的全部内容。可用 ⌘Z 撤销。';
    cancel.onclick=cellDismissal(dialog,currentCell());
    ok.onclick=()=>{
      if(!dialog.open||!ready()||state.text!==original||editor.start!==start||editor.end!==end)return;
      dialog.close();dialog.remove();
      let from=start,to=end;
      // Consume one redundant separator only. Keep the adjacent paragraphs
      // separate, including when the last row had no final line break.
      if((!start||original.slice(start-2,start)==='\n\n')&&original.startsWith('\n\n',end))to+=2;
      else if(end===original.length&&original.slice(start-2,start)==='\n\n')from-=2;
      editCommands.record([start,start,'none'],[from,from,'none'],()=>replaceRange(from,to,''));
      draw(from);
    };
    root.append(dialog);dialog.showModal();cancel.focus();
  };
  function position(dialog,button){
    const anchor=button.getBoundingClientRect();
    const x=button===size?anchor.left:anchor.right-dialog.offsetWidth;
    const y=anchor.bottom+dialog.offsetHeight+12>innerHeight&&anchor.top>=dialog.offsetHeight+12?
      anchor.top-dialog.offsetHeight-6:anchor.bottom+6;
    dialog.style.left=Math.max(6,Math.min(innerWidth-dialog.offsetWidth-6,x))+'px';
    dialog.style.top=Math.max(6,Math.min(innerHeight-dialog.offsetHeight-6,y))+'px';
  }
  return (dialog,rows,cols,update)=>{
    const input=currentCell(),selection=[input.selectionStart,input.selectionEnd,input.selectionDirection];
    const sync=macGridSizePicker(dialog,rows,cols,update);
    dialog.onpointerdown=e=>{
      if(e.target!==dialog)return;
      const rect=dialog.getBoundingClientRect();
      if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)
        dialog.oncancel(e);
    };
    return {sync,ready,position:()=>position(dialog,size),restore(){
      if(!ready())return;
      const next=currentCell();
      if(input.dataset.row===next.dataset.row&&input.dataset.col===next.dataset.col)
        next.setSelectionRange(...selection);
    }};
  };
}

// The matrix changes just the two draft numbers. The same crop warning,
// cell limit and Rust command handle both numeric and pointer input.
function macGridSizePicker(dialog,rows,cols,update,insert=false){
  dialog.classList.add('mac-grid-size');
  const sheet=document.createElement('section');
  sheet.setAttribute('role','group');sheet.setAttribute('aria-label','快速选择行列数');
  const label=document.createElement('output');
  label.setAttribute('aria-live','off');
  dialog.querySelector('strong').after(label,sheet);
  const height=insert?10:6,width=insert?6:8;
  sheet.style.gridTemplateColumns='repeat('+width+',1fr)';
  const value=(h,w)=>h+' 行 × '+w+' 列';
  function paint(h,w){
    label.textContent=Number.isInteger(h)&&h>0&&Number.isInteger(w)&&w>0?value(h,w):'';
    for(const cell of sheet.children){
      const row=+cell.dataset.h,col=+cell.dataset.w;
      cell.classList.toggle('included',row<=h&&col<=w);
      if(insert)cell.classList.toggle('preview-end',row===h&&col===w);
    }
  }
  function sync(){
    const h=rows.valueAsNumber,w=cols.valueAsNumber;
    const selected=(Math.min(height,h)-1)*width+Math.min(width,w)-1;
    const index=h>0&&w>0&&Number.isInteger(h)&&Number.isInteger(w)?selected:0;
    for(const [i,cell] of [...sheet.children].entries()){
      cell.tabIndex=i===index?0:-1;
      if(!insert)cell.setAttribute('aria-pressed',String(+cell.dataset.h===h&&+cell.dataset.w===w));
    }
    paint(h,w);
  }
  // For a new table Return accepts exactly the dimensions being shown.
  // Keep the hand-entered draft separate so a detour over the grid cannot
  // erase it. Resizing existing content still needs an explicit choice.
  let draft;
  function preview(h,w){
    if(!insert)return paint(h,w);
    // An incomplete numeric entry (e.g. "1e") has no recoverable .value.
    if(rows.validity.badInput||cols.validity.badInput)return;
    draft??=[rows.value,cols.value];
    rows.value=h;cols.value=w;update();
    // Select the preview before the next keystroke. Rewriting a focused
    // number input during beforeinput can cancel WebKit's first digit.
    if(document.activeElement===rows)rows.select();
    if(document.activeElement===cols)cols.select();
  }
  function restore(){
    if(!draft)return sync();
    [rows.value,cols.value]=draft;draft=null;update();
  }
  if(insert){
    for(const field of [rows,cols]){
      field.oninput=()=>{
        if(!draft)return;
        // The edited number is already in the control. Restore only its
        // untouched companion, and leave current selection and IME alone.
        if(field===rows)cols.value=draft[1];else rows.value=draft[0];
        draft=null;
      };
    }
  }
  for(let h=1;h<=height;h++)for(let w=1;w<=width;w++){
    const cell=document.createElement('button');
    cell.type='button';
    cell.dataset.h=h;cell.dataset.w=w;
    cell.setAttribute('aria-label',value(h,w));
    cell.onfocus=()=>preview(h,w);
    // Opening the panel beneath a stationary pointer can deliver a late
    // pointerenter after arrow keys have already selected another cell.
    // Only actual motion or a click should take the keyboard's place.
    if(insert)cell.onpointermove=()=>{
      if(!draft||rows.valueAsNumber!==h||cols.valueAsNumber!==w)preview(h,w);
    };
    else cell.onpointerenter=()=>preview(h,w);
    cell.onclick=()=>{
      draft=null;rows.value=h;cols.value=w;update();
      if(insert)dialog.querySelector('form').requestSubmit();
    };
    sheet.append(cell);
  }
  sheet.onpointerleave=()=>{
    const cell=document.activeElement;
    if(insert&&sheet.contains(cell))preview(+cell.dataset.h,+cell.dataset.w);
    else restore();
  };
  sheet.onfocusout=e=>{if(!sheet.contains(e.relatedTarget))restore()};
  sheet.onkeydown=e=>{
    if(e.isComposing||e.keyCode===229||e.altKey||e.ctrlKey||e.metaKey)return;
    if(insert&&draft&&e.key==='Enter'){
      e.preventDefault();e.stopPropagation();
      dialog.querySelector('form').requestSubmit();return;
    }
    let h=+e.target.dataset.h,w=+e.target.dataset.w;
    switch(e.key){
      case 'ArrowUp': h=Math.max(1,h-1);break;
      case 'ArrowDown': h=Math.min(height,h+1);break;
      case 'ArrowLeft': w=Math.max(1,w-1);break;
      case 'ArrowRight': w=Math.min(width,w+1);break;
      default:return;
    }
    e.preventDefault();e.stopPropagation();
    sheet.children[(h-1)*width+w-1].focus();
  };
  return sync;
}
