// All commands use the same Rust replacement plan. Capturing the two
// selections here lets undo restore them even after a virtual window moves.
const editCommands=(()=>{
  let recording=null;
  const units=[['word','词语'],['sentence','句子'],['line','逻辑行'],['style','样式范围'],['block','整块']];
  const actions=[['select','选中'],['delete','删除'],['previous','前移'],['next','后移']];
  const allowed=()=>!state.readOnly&&!composing&&!pageBusy&&!switching&&active?.field?.isConnected&&
    !document.querySelector('dialog[open],#find-panel,#page-search');
  function capture(start,end,direction,cell,macEdge){
    const point=i=>state.large?flow.store.point(i):i;
    return {start:point(start),end:point(end),direction,...(cell&&{cell}),...(macEdge&&{macEdge})};
  }
  function history(){
    if(!recording)return;
    const {before,after}=recording;
    return {before,after:capture(...after)};
  }
  // Start/end are global UTF-16 offsets within the mounted source text.
  // Save the old window's points before run() mutates the page map.
  function record(before,after,run){
    const previous=recording;
    // A command may already have captured the original document points
    // before navigating to a distant target (e.g. the YAML header).
    recording={before:Array.isArray(before)?capture(...before):before,after};
    try{return run()}finally{recording=previous}
  }
  // A break between two identical list prefixes can match on either
  // side of the cut. A command may not have updated the textarea yet.
  // Use its intended caret only if that exact splice reproduces the text.
  function spliceStart(start,old,next,prefix,suffix){
    const n=Math.min(old.length,next.length);
    if(old.length===next.length||prefix+suffix!==n||
       active?.start!==start||active.end!==start+old.length)return;
    const f=active.field,after=recording?.after;
    let tail;
    if(f&&f.selectionStart===f.selectionEnd&&f.value===next)tail=f.selectionStart;
    else if(after&&after[0]===after[1]&&!after[3])tail=after[0]-start;
    else return;
    const head=tail-(next.length-n);
    if(head>=0&&head<=prefix&&!/[\udc00-\udfff]/.test(old.charAt(head))&&
       !/[\udc00-\udfff]/.test(next.charAt(tail))&&old.slice(head+old.length-n)===next.slice(tail))
      return head;
  }
  function orient(direction){
    const field=active?.field;
    // WebKit can revive an explicit forward range as undirected after
    // mounting a fresh textarea. Restore its anchor without moving a caret.
    if(field&&(direction==='backward'||direction==='forward'&&field.selectionStart!==field.selectionEnd))
      field.setSelectionRange(field.selectionStart,field.selectionEnd,direction);
  }
  function words(text){
    if(!globalThis.Intl?.Segmenter||!/\p{Script=Han}/u.test(text))return [];
    const result=[];
    for(const {segment,index,isWordLike} of new Intl.Segmenter('zh',{granularity:'word'}).segment(text)){
      if(isWordLike||/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(segment))
        result.push([index,index+segment.length]);
    }
    return result;
  }
  const mac=()=>desktop&&window.__rillMac===true;
  // Keep a word command inside the visible text. Otherwise trimming the
  // last space can turn a heading or an empty task back into plain prose.
  function wordBounds(body,start,end,left,right){
    const base=active.start,a=start-base,b=end-base;
    const plan=macBlocks.describe(body,active.block);
    if(!plan&&!active.inlineLayout?.runs?.length)return [left,right];
    const row=plan&&macBlocks.visible(plan).find(r=>a>=r.body&&b<=r.end);
    if(plan&&!row)throw Error('请在同一行的正文中选择词语');
    let from=row?.body??0,to=row?.end??body.length;
    const layout=active.inlineLayout;
    if(layout?.source===body)for(const run of layout.runs??[]){
      if(run.tag==='punctuation')continue;
      if(a>=run.body&&b<=run.tail){
        from=Math.max(from,run.body);to=Math.min(to,run.tail);
      }else if(a>=run.end)from=Math.max(from,run.end);
      else if(b<=run.start)to=Math.min(to,run.start);
      else throw Error('请在同一样式的正文中选择词语');
    }
    return [base+from,base+to];
  }
  function region(value,start,end,action){
    let left=0,right=state.text.length,first=true,last=true;
    const field=active.field,body=field.value;
    const literal=!state.raw&&value!=='block'&&(equationBounds(body)??(()=>{
      const f=completeFence(body);
      if(f)return {start:f.body,end:f.bodyEnd};
    })());
    if(literal){
      left=active.start+literal.start;
      right=active.start+literal.end;
      if(start<left||end>right)throw Error('请将光标放在代码或公式内容中，或使用整块操作');
      if(value==='style')throw Error('代码与公式内容不按 Markdown 样式处理');
    }else if(!state.raw&&!state.dense&&!state.large&&!['block','line'].includes(value)){
      left=active.start;right=active.end;
    }else if(state.large){
      const {pieces,total}=flow.store;
      first=pieces[0].page===0;
      last=pieces.at(-1).page===total-1;
    }
    if(mac()&&!literal&&!state.raw&&value==='word'&&['select','delete'].includes(action)&&
        !active.block.literal&&['heading','paragraph','quote','list'].includes(active.block.kind)){
      const [from,to]=wordBounds(body,start,end,left,right);
      first||=from>left;last||=to<right;
      left=from;right=to;
    }
    // Avoid scanning a multi-megabyte source field to edit one word.
    const margin=value==='word'?2048:96*1024;
    if(end-start>256*1024)throw Error('选区过长，请选择较小范围');
    if(start-left>margin){
      left=start-margin;
      if(/[\udc00-\udfff]/.test(state.text[left]))left--;
      first=false;
    }
    if(right-end>margin){
      right=end+margin;
      if(/[\udc00-\udfff]/.test(state.text[right]))right++;
      last=false;
    }
    const text=state.text.slice(left,right);
    const scope={truncated_left:!first,truncated_right:!last};
    if(value==='word'&&text.length<16384)scope.words=words(text);
    return {text,scope,left};
  }
  // A complete rendered row already supplies both boundaries used by
  // wordBounds. Rebinding its window would make the next keystroke race a
  // disk read and turn the row back into provisional source text.
  function localWord(action,value){
    if(value!=='word'||!mac()||state.raw||!['select','delete'].includes(action))return false;
    const {field,block,start,end}=active;
    if(field.value.length>8192||field.value!==state.text.slice(start,end))return false;
    const plan=macBlocks.describe(field.value,block);
    if(!plan)return false;
    const row=macBlocks.visible(plan).find(r=>field.selectionStart>=r.body&&field.selectionEnd<=r.end);
    if(!row)return false;
    const {pieces,total}=flow.store;
    return (start+row.start>0||pieces[0].page===0)&&
      (start+row.end<state.text.length||pieces.at(-1).page===total-1);
  }
  async function execute(action,value){
    if(!allowed())return notify('请先在可编辑的文字中放置光标');
    const selectContext=value==='context'&&action==='select'&&mac();
    if(value==='context'){
      value=state.raw||['code','math','table-fragment','metadata','list','quote'].includes(active.block.kind)||
        completeFence(active.field.value)||equationBounds(active.field.value)?'line':'sentence';
    }
    const direction=active.field.selectionDirection;
    try{
      if(state.large&&!localWord(action,value)){
        const needed=flow.expandSelection();
        if(needed&&(!await needed||!allowed()))return;
      }
      const [start,end]=selection().map(i=>active.start+i);
      let {left,text,scope}=region(value,start,end,action);
      if(selectContext&&!state.raw){
        // A logical Markdown row starts before its marker. The visible
        // line starts after it, including on a nested quote or a task.
        const field=active.field,plan=macBlocks.describe(field.value,active.block);
        const row=plan&&macBlocks.visible(plan).find(r=>field.selectionStart>=r.body&&field.selectionEnd<=r.end);
        if(row){
          left=active.start+row.body;text=field.value.slice(row.body,row.end);
          scope={};value='line';
        }
      }
      const plan=call({op:'scopeEdit',action,value,scope,text,start:start-left,end:end-left});
      const a=left+plan.start,b=left+plan.end;
      if(action==='select'&&a>=active.start&&b<=active.end){
        active.field.focus({preventScroll:true});
        active.field.setSelectionRange(a-active.start,b-active.start,direction);
        markCaret();showCaret();return;
      }
      if(action!=='select'){
        record([start,end,direction],[a,b,direction],()=>replaceRange(left+plan.from,left+plan.to,plan.text));
      }
      draw(a,b);orient(direction);
    }catch(err){notify(err.message)}
  }
  function reveal(){
    if(!mac()||switching||pageBusy||composing||document.querySelector('dialog[open],#find-panel,#page-search'))return;
    const field=active?.field;
    if(!field)return streamSelection.reveal();
    if(!field.isConnected||field!==document.activeElement)return;
    // Use the moving end of a selection, including the projected glyphs
    // of a wrapped paragraph. Do not reset the textarea's native range.
    const marks=active.node.querySelectorAll('.inline-sheet .mac-text-selection');
    const back=field.selectionDirection==='backward';
    const mark=back?marks[0]:marks[marks.length-1];
    const rects=mark?.getClientRects(),edge=back?rects?.[0]:rects?.[rects.length-1];
    let y=edge?.height?edge.top+edge.height/2:caretY(field);
    if(field.scrollHeight>field.clientHeight+2&&getComputedStyle(field).overflowY==='auto'){
      const box=field.getBoundingClientRect();
      if((back?field.selectionStart:field.selectionEnd)===0)field.scrollTop=0;
      if(y<box.top+8||y>box.bottom-8){
        const old=field.scrollTop;
        field.scrollTop+=y-box.top-box.height*.44;
        y-=field.scrollTop-old;
      }
    }
    const pane=scrollPane.getBoundingClientRect();
    if(y<pane.top+10||y>pane.bottom-10)scrollPane.scrollTop+=y-pane.top-pane.height*.44;
  }
  function open(){
    if(!allowed())return notify('请先在可编辑的文字中放置光标');
    const field=active.field,dialog=document.createElement('dialog');
    const [a,b]=selection(),direction=field.selectionDirection;
    function restore(){
      if(field!==active?.field||!field.isConnected)return false;
      field.focus({preventScroll:true});
      field.setSelectionRange(a,b,direction);
      return true;
    }
    dialog.id='edit-panel';dialog.setAttribute('aria-label','编辑范围');
    dialog.innerHTML='<header><strong>编辑范围</strong><button aria-label="关闭">×</button></header>'+
      '<div></div><p>样式范围包含标记。移动时与相邻的同类范围交换位置。</p>';
    const grid=dialog.querySelector('div');
    function close(){dialog.close();dialog.remove();return restore()}
    dialog.querySelector('button').onclick=close;
    dialog.oncancel=e=>{e.preventDefault();close()};
    for(const [value,name] of units){
      const label=document.createElement('span');
      label.textContent=name;grid.append(label);
      for(const [action,verb] of actions){
        const control=document.createElement('button');
        control.id='edit-'+action+'-'+value;
        control.textContent=verb;
        control.setAttribute('aria-label',verb+name);
        control.onclick=()=>{
          if(close())execute(action,value);
        };
        grid.append(control);
      }
    }
    dialog.onclose=()=>dialog.remove();
    document.body.append(dialog);
    dialog.showModal();grid.querySelector('button').focus();
  }
  hooks.start.push(()=>{
    button('#tools','编辑…','按词、句子、逻辑行、样式或整块编辑 (F7)',open,'edit-commands');
    resetHooks.push(()=>$('#edit-panel')?.close());
  });
  hooks.key.push((event,key,mod)=>{
    if(mac()&&event.metaKey&&!event.ctrlKey&&!event.altKey&&!event.shiftKey&&key==='j'&&
       (event.target===active?.field||event.target===flow.parkedField||event.target===document.body||event.target.id==='stream-selection')){
      event.preventDefault();if(!event.repeat)reveal();return true;
    }
    let command;
    if(!mod&&!event.altKey&&!event.shiftKey&&key==='f7')command=open;
    if(mod&&!event.altKey){
      if(event.shiftKey&&key==='backspace')command=()=>execute('delete','context');
      if(event.shiftKey&&key==='l')command=()=>execute('select','line');
      const commandKey=mac()&&event.metaKey&&!event.ctrlKey;
      if(!event.shiftKey&&key==='e')command=()=>execute('select',commandKey?'style':'word');
      if(commandKey&&!event.shiftKey&&key==='l')command=()=>execute('select','context');
      if(commandKey&&key==='d')command=()=>execute(event.shiftKey?'delete':'select','word');
    }
    if(mod&&event.altKey&&!event.shiftKey&&['arrowup','arrowdown'].includes(key)){
      command=()=>execute(key==='arrowup'?'previous':'next','line');
    }
    if(!command||!allowed()||active.field!==event.target)return false;
    event.preventDefault();
    if(!event.repeat)command();
    return true;
  });
  return {execute,reveal,open,history,orient,record,spliceStart};
})();
