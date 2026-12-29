// Operate on exactly one complete physical row. Repeated headings and the
// literal ends of a row split by an I/O boundary never have a cell input.
const streamGridRows=(()=>{
  function available(input){
    return !composing&&!pageBusy&&!state.readOnly&&!switching&&
      active?.fragmentCell?.input===input&&input.isConnected;
  }
  function apply(input,action,focusCol){
    if(!available(input))return;
    const snap=streamGridPath.capture(),b=active.block;
    const from=flow.store.local(snap.point),{gridPart}=b;
    const row=Number(input.dataset.row),col=snap.col;
    const stale=()=>notify('表格位置已变动，请重新选中单元格');
    if(from==null||from>0&&state.text[from-1]!=='\n'||from<b.start||
       state.text.slice(from,from+snap.source.length)!==snap.source)return stale();
    // A live edit in the header may have changed its length. Read back
    // both physical lines, including the alignment row, from the editor.
    const header=row?gridPart.header:state.text.slice(from,from+gridPart.rowsAt).replace(/\n$/,'');
    const stop=from+(row?snap.source:header).length;
    if(stop>b.end)return stale();
    const eof=stop===state.text.length&&flow.store.pieces.at(-1).page===flow.store.total-1;
    if(!eof&&state.text[stop]!=='\n')return stale();
    const physical=state.text.slice(from,stop+1);
    let plan;
    try{
      plan=call({op:'grid',action:'fragmentRow'+action,text:header,row,col,value:physical});
    }catch(error){return notify(error.message)}
    if(plan.before&&(!from||state.text[from-1]!=='\n'))return stale();
    const a=from+plan.start-Number(!!plan.before),z=from+plan.end;
    let target=null;
    if(action!=='Delete')target=from+plan.focus;
    else if(row+1<input.closest('table').rows.length)target=from;
    else if(row>1)target=state.text.lastIndexOf('\n',from-2)+1;
    else if(!gridPart.repeated)target=b.start;
    const after=target==null?a:target+1;
    const before=state.caret;
    editCommands.record([before,before,'none'],[after,after,'none'],()=>replaceRange(a,z,plan.value));
    if(target==null)draw();
    else draw(after,after,{fragmentRow:target,col:focusCol??col,still:true});
  }
  async function move(input,step){
    if(!available(input))return;
    const row=Number(input.dataset.row),owner=active,store=flow.store;
    const {header,repeated}=owner.block.gridPart;
    if(!row||step<0&&row===1&&!repeated)return notify('不能移动表头');
    const snap=streamGridPath.capture(),{source,col,selection}=snap;
    const valid=()=>owner===active&&available(input)&&document.activeElement===input&&
      input.value===snap.value&&input.selectionStart===selection[0]&&input.selectionEnd===selection[1];
    // Reuse cell navigation to demand a real, adjacent row of this same
    // table. Nothing is written while awaiting the next source window.
    const ok=await flow.focusCell(snap.point,{source,step,col:0},valid);
    if(!ok){if(valid())notify('已到可移动区域边界');return}
    if(store!==flow.store||!available(document.activeElement))return;
    const other=streamGridPath.capture(),from=store.local(snap.point),to=store.local(other.point);
    try{
      if(!Number(active.fragmentCell.input.dataset.row)||from==null||to==null||
        state.text.slice(from,from+source.length)!==source||
        (step>0?from+source.length+1!==to:to+other.source.length+1!==from))
        throw Error('只能移动相邻的数据行');
      const a=Math.min(from,to),z=step>0?to+other.source.length:from+source.length;
      const pair=state.text.slice(a,z);
      const action=step>0?'fragmentRowDown':'fragmentRowUp';
      const plan=call({op:'grid',action,text:header,row,col,value:pair});
      const target=a+plan.focus,after=target+1;
      if(plan.value!==pair)editCommands.record([from+1,from+1,'none'],[after,after,'none'],
        ()=>replaceRange(a,z,plan.value));
      draw(after,after,{fragmentRow:target,col,selection,still:true});
    }catch(error){
      notify(error.message);
      if(owner!==active)streamGridPath.restore(snap);
    }
  }
  function swap(input,from,to){
    if(!available(input)||input!==document.activeElement||pendingSave!==null||flow.reading||
       !from||!to||from.heading||to.heading||from.start===to.start)return;
    const snap=streamGridPath.capture();
    const {gridPart}=active.block;
    if(!snap||!streamGridSelection.same(from,to)||!streamGridSelection.same(from,gridPart)||
       [from,to].some(row=>state.text.slice(row.start,row.end)!==row.text))
      return notify('表格已变动，请重新拖动');
    const down=from.start<to.start,[a,b]=down?[from,to]:[to,from];
    if(b.end-a.start>256*1024)return notify('整行操作每次最多 256 KiB');
    const text=state.text.slice(a.start,b.end);
    try{
      const action=down?'fragmentSwapDown':'fragmentSwapUp',col=snap.col;
      let row=1;
      for(let i=text.indexOf('\n');i!==-1;i=text.indexOf('\n',i+1)){
        if(++row>512)return notify('整行操作每次最多 512 行');
      }
      const plan=call({op:'grid',action,text:from.header,col,row,value:text});
      const target=a.start+plan.focus;
      const selection=from.text===snap.source&&flow.store.local(snap.point)===from.start?snap.selection:undefined;
      if(plan.value!==text)editCommands.record([from.start+1,from.start+1,'none'],[target+1,target+1,'none'],
        ()=>replaceRange(a.start,b.end,plan.value));
      draw(target+1,target+1,{fragmentRow:target,col,selection,still:true});
    }catch(error){notify(error.message)}
  }
  function menu(event,input){
    if(!available(input))return;
    event.preventDefault();event.stopPropagation();
    const dialog=document.createElement('dialog');
    dialog.className='grid-menu';dialog.setAttribute('aria-label','长表格行操作');
    function item(label,action,body=false,disabled=false){
      const el=document.createElement('button');
      el.type='button';el.textContent=label;el.disabled=disabled||body&&input.dataset.row==='0';
      el.onclick=()=>{
        dialog.close();dialog.remove();
        if(available(input))action();
      };
      dialog.append(el);return el;
    }
    item('在上方插入行',()=>apply(input,'Before'),true);
    item('在下方插入行',()=>apply(input,'After'));
    item('删除当前行',()=>apply(input,'Delete'),true);
    item('上移当前行',()=>move(input,-1),true);
    item('下移当前行',()=>move(input,1),true);
    dialog.append(document.createElement('hr'));
    const col=Number(input.dataset.col),width=input.closest('table').rows[0].cells.length;
    item('在左侧插入列',()=>streamGridColumns.open(input,'before'),false,width>=64);
    item('在右侧插入列',()=>streamGridColumns.open(input,'after'),false,width>=64);
    item('删除当前列',()=>streamGridColumns.open(input,'delete'),false,width<=1);
    item('左移当前列',()=>streamGridColumns.open(input,'moveLeft'),false,col===0);
    item('右移当前列',()=>streamGridColumns.open(input,'moveRight'),false,col+1===width);
    dialog.append(document.createElement('hr'));
    const align=input.closest('th,td').style.textAlign||'none';
    for(const [kind,label] of Object.entries(streamGridColumns.alignments)){
      const button=item(label,()=>streamGridColumns.open(input,kind));
      button.setAttribute('aria-pressed',String(align===kind));
    }
    dialog.append(document.createElement('hr'));
    const range=[input.selectionStart,input.selectionEnd,input.selectionDirection];
    item('插入行内公式',()=>{
      input.focus({preventScroll:true});
      input.setSelectionRange(...range);
      executeEditorCommand('inlineMath');
    });
    item('选择当前单元格',()=>input.select());
    item('矩形选择',()=>streamGridSelection.begin(input));
    item('选择整行源码',()=>input.dispatchEvent(new Event('select-grid-row')));
    dialog.onkeydown=e=>{
      if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return;
      e.preventDefault();
      const buttons=[...dialog.querySelectorAll('button:enabled')],n=buttons.length;
      const next=buttons.indexOf(document.activeElement)+(e.key==='ArrowUp'?-1:1);
      buttons[e.key==='Home'?0:e.key==='End'?n-1:(next+n)%n].focus();
    };
    dialog.onclose=()=>dialog.remove();
    dialog.onclick=e=>e.stopPropagation();
    dialog.onpointerdown=e=>{e.stopPropagation();if(e.target===dialog)dialog.close()};
    active.node.append(dialog);dialog.showModal();
    const box=input.getBoundingClientRect();
    dialog.style.left=Math.max(6,Math.min(innerWidth-dialog.offsetWidth-6,event.clientX||box.left))+'px';
    dialog.style.top=Math.max(6,Math.min(innerHeight-dialog.offsetHeight-6,event.clientY||box.bottom))+'px';
  }
  return {menu,apply,move,swap};
})();
