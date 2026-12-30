// Keep the anchor outside the projected DOM. A disappearing textarea is
// allowed to relinquish its nodes, but not the user's Shift-click origin.
const streamSelection=(()=>{
  const mac=desktop&&window.__rillMac===true;
  const formats=new Map([['bold','粗体'],['italic','斜体'],['code','行内代码'],['strike','删除线']]);
  if(mac)formats.set('underline','下划线').set('mark','高亮')
    .set('sup','上标').set('sub','下标').set('kbd','键盘按键');
  const inputFormats=new Map([['formatBold','bold'],['formatItalic','italic'],['formatStrikeThrough','strike'],
    ['formatUnderline','underline'],['formatSuperscript','sup'],['formatSubscript','sub']]);
  const acceptsShortcut=id=>formats.has(id)&&(mac||id!=='strike');
  let chosen,remembered,painted,field,resetInput;
  const enabled=()=>state.large&&flow.store&&!switching&&!composing&&!pageBusy;
  function remember(){
    if(!enabled()||!active?.field||active.inlineEquation)return;
    const f=active.field;
    const start=flow.cursor(),end=flow.cursor(true),direction=f.selectionDirection;
    remembered={store:flow.store,start,end,direction,point:direction==='backward'?end:start};
  }
  // A scroll can remove the entire text window. Rebind by document
  // points, never by the numeric offsets of the newly displayed text.
  async function reveal(){
    if(!enabled()||streamInput.hold()||active)return;
    const item=chosen??remembered;
    if(item?.store!==flow.store)return;
    const focus=document.activeElement;
    const valid=()=>enabled()&&item.store===flow.store&&!active&&focus===document.activeElement&&
      (chosen??remembered)===item&&!document.querySelector('dialog[open],#find-panel,#page-search');
    if(chosen){
      if(chosen.preview||!chosen.data||focus!==field)return;
      const {store,focus:point,span}=item;
      if(store.local(point)==null)await flow.jump(point,point,false,valid,{revealSpan:item});
      const at=store.local(point);
      if(valid()&&at!=null)flow.revealSelection(Math.max(0,at-(span.direction==='backward'?0:1)));
    }else if(item.start&&!state.readOnly&&(focus===document.body||focus===flow.parkedField)){
      const {start,end,direction}=item;
      await flow.jump(start,end,true,()=>valid()&&!state.readOnly,{direction,keepRange:!!streamSpan.compare(start,end)});
    }
  }
  // Commands that operate on one editor cannot address a remote span.
  // Drawing at state.caret would tear down the selection and edit an
  // unrelated line, even if a recovery dialog just retained queued text.
  function rejectCommand(){
    if(!chosen)return false;
    if(streamInput.hold())return true;
    if(enabled()&&field.isConnected&&!document.querySelector('dialog[open]'))
      field.focus({preventScroll:true});
    notify('此操作需要在同一编辑区内选择文字或定位光标');
    return true;
  }
  function handleCommand(action){
    if(!chosen)return false;
    const label=formats.get(action);
    if(!label)return rejectCommand();
    streamFormat({op:'streamFormat',action},'切换'+label);
    return true;
  }
  function clear(){
    flow.releaseField();
    remembered=null;
    if(!chosen)return;
    chosen=painted=null;
    resetInput();
    streamHighlight.clear();
    field.remove();
    documentStats.schedule();
  }
  function paint(){
    if(!chosen||painted===blocks)return;
    if(chosen.store!==flow.store)return clear();
    if(mac&&!chosen.preview)chosen.reader??=flow.selectionWindow(chosen.focus);
    streamHighlight.show(chosen.span,chosen.store);
    painted=blocks;
  }
  function select(anchor,focus,x,y,data,preview=false,resolving=false){
    if(!enabled())return;
    clear();
    if(!preview&&!resolving&&!streamSpan.compare(anchor,focus))return flow.jump(focus,focus,!state.readOnly);
    if(active)draw();
    getSelection()?.removeAllRanges();
    chosen={anchor,focus,span:streamSpan.ordered(anchor,focus),store:flow.store,data,preview};
    paint();
    if(preview)return;
    // The focus target is independent of the virtualized paper. It lets
    // WebKit route native edit-menu events to this particular selection.
    field.style.left=Math.max(0,Math.min(x??0,innerWidth-2))+'px';
    field.style.top=Math.max(0,Math.min(y??0,innerHeight-2))+'px';
    document.body.append(field);
    field.value='\u2060';
    field.focus({preventScroll:true});
    field.select();
    if(resolving)return chosen;
    if(!data)streamClipboard.prepare(chosen);
    else documentStats.schedule();
  }
  // Scrolling may evict even the moving end. Repaint just its immediate
  // neighbours from the verified source pages before measuring a line.
  // This also supersedes an in-flight scroll to a different disk window.
  function mountFocus(item){
    if(!mac||item!==chosen||!enabled()||active||item.preview||item.store!==flow.store||
       state.raw||state.readOnly||streamInput.pending||!item.data)return;
    const {store,focus}=item;
    const pos=store.local(focus);
    if(pos==null||flow.reading){
      if(!streamSpan.current(item,pageEdits))return;
      flow.afterSpan(focus,item.data.records.map(r=>r.entry),false,item.reader);
    }else if(!blocks.some(b=>b.start<=pos&&pos<=b.end&&b.node?.isConnected)){
      flow.revealSelection(pos);
    }
  }
  function moveFocus(item,pos){
    if(item!==chosen||!enabled()||item.store!==flow.store||item.preview||streamInput.pending)return false;
    const {anchor,store}=item;
    // Page N's end and page N+1's start name the same source caret.
    const focus=store.local(anchor)===pos?anchor:store.point(pos);
    let data;
    if(mac&&item.data&&focus!==anchor){
      try{data=streamSpan.resize(item,pageEdits,streamSpan.ordered(anchor,focus))}
      catch(error){
        // The requested range is no longer actionable. Retire the old
        // clipboard bytes before a following Delete, cut or IME commit.
        // A Shift step back into bounds will revalidate the whole span.
        const failed=pending(anchor,focus);
        if(failed)failed.reason=error.message;
        notify(error.message);
        return !!failed;
      }
    }
    select(anchor,focus,undefined,undefined,data);
    return true;
  }
  // Own keystrokes immediately, but do not publish the partial range to
  // copy, cut or replacement until both sides of the cluster are known.
  function pending(anchor,focus){
    return select(anchor,focus,undefined,undefined,undefined,false,true);
  }
  function resolved(item,anchor,focus,records){
    if(item!==chosen||item.store!==flow.store)return;
    if(!composing&&!streamInput.pending&&!streamSpan.compare(anchor,focus))return select(anchor,focus);
    item.anchor=anchor;item.focus=focus;item.reader=null;
    item.span=streamSpan.ordered(anchor,focus);
    painted=null;
    if(!composing&&!streamInput.pending)flow.afterSpan(focus,records,false);
    paint();
    streamClipboard.prepare(item);
    streamInput.ready(item);
  }
  function picturePoint(block,slot,x){
    if(!mac||state.raw||!macRanges.supports(block)||block.end-block.start>8192)return;
    const rect=slot.getBoundingClientRect();
    if(!rect.width||!rect.height)return;
    const text=state.text.slice(block.start,block.end);
    let run;
    if(active?.block===block){
      const box=slot.closest('.inline-typeset-image');
      const layout=box?.closest('.inline-sheet')?.layout;
      if(layout?.source!==text||active.field?.value!==text||!layout.runs.includes(box.picture))return;
      const img=slot.restoreImage??slot;
      run=box.picture;
      if(run.image.path!==img.dataset.path||run.image.alt!==img.alt)return;
    }else run=verifiedMacPictures(block,text)?.find(p=>p.node===slot)?.run;
    if(run)return flow.store.point(block.start+(x-rect.left<rect.width/2?run.start:run.end));
  }
  function point(e){
    if(e.target.closest('button,input,textarea,select,a,.grid-editor,.doc-toc'))return;
    const b=blocks.find(b=>b.node?.contains(e.target));
    const slot=e.target.closest('img,.image-missing');
    if(slot)return picturePoint(b,slot,e.clientX);
    const math=mac&&hitMacInline(e.target,e.clientX,e.clientY);
    if(math){
      const hit=macRanges.formulaHit(b,math,e.clientX);
      return hit&&flow.store.point(hit.at);
    }
    if(e.target.closest('math'))return;
    if(b?.literal)return flow.store.point(streamLiteral.point(e,b));
    if(b?.gridPart){
      const pos=streamTable.point(b,e);
      return pos==null?undefined:flow.store.point(pos);
    }
    if(!b||!['source','context-pending','paragraph','heading','list','quote','code'].includes(b.kind))return;
    const at=pointerOffset(e,b);
    return at==null?undefined:flow.store.point(at);
  }
  function holdPointer(e){
    if(!streamInput.hold())return false;
    e.preventDefault();
    e.stopImmediatePropagation();
    return true;
  }
  function down(e){
    if(holdPointer(e))return;
    if(!enabled()||e.button||e.ctrlKey||e.metaKey||e.altKey)return;
    const local=localInline.origin(e);
    // Shift-click within the projected paragraph belongs to its textarea.
    if(local!=null&&e.shiftKey||local==null&&e.defaultPrevented)return;
    const to=local!=null?flow.store.point(local):point(e);
    if(e.shiftKey&&to){
      if(!chosen)remember();
      const from=chosen?.anchor??(remembered?.store===flow.store?remembered.point:null);
      if(from){
        e.preventDefault();
        select(from,to,e.clientX,e.clientY);
        return;
      }
    }
    clear();
    if(to)remembered={point:to,store:flow.store};
    if(!e.shiftKey)streamDrag.begin(e,to);
  }
  function key(e){
    if(e.target!==field||!chosen||!enabled()||e.isComposing||e.keyCode===229)return;
    if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.defaultPrevented&&
       !shortcutTextInput(e)){
      const key=shortcutEditor.editorKey(e);
      const action=e.shiftKey?(key==='x'?'strike':mac&&e.metaKey&&key==='h'?'mark':null):
        key==='b'?'bold':key==='i'?'italic':mac&&e.metaKey&&key==='u'?'underline':null;
      if(!action)return;
      e.preventDefault();
      if(!e.repeat&&!state.readOnly)handleCommand(action);
      return;
    }
    if(e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return;
    if(!['Escape','ArrowLeft','ArrowRight','ArrowDown','ArrowUp'].includes(e.key))return;
    const {span,focus}=chosen;
    const at=e.key==='Escape'?focus:['ArrowUp','ArrowLeft'].includes(e.key)?span.start:span.end;
    e.preventDefault();
    if(e.key==='Escape')streamInput.cancel();
    else if(streamInput.hold())return;
    clear();
    flow.jump(at,at,!state.readOnly);
  }
  async function restore(span,data){
    const {start,end,direction}=span;
    const [anchor,focus]=direction==='backward'?[end,start]:[start,end];
    const store=flow.store;
    if(data){
      flow.afterSpan(focus,data.records.map(r=>r.entry),false);
      return select(anchor,focus,undefined,undefined,data);
    }
    if(await flow.jump(focus,focus,false,undefined,{replay:true})&&store===flow.store)select(anchor,focus);
  }
  hooks.start.push(()=>{
    field=document.createElement('textarea');
    field.id='stream-selection';
    field.setAttribute('aria-label','跨段选区');
    field.spellcheck=false;
    field.addEventListener('keydown',key);
    field.addEventListener('beforeinput',event=>{
      const action=inputFormats.get(event.inputType);
      if(!formats.has(action)||event.defaultPrevented||event.isComposing)return;
      event.preventDefault();
      if(enabled()&&!state.readOnly)handleCommand(action);
    });
    field.addEventListener('copy',streamClipboard.copy);
    resetInput=streamCut.bind(field);
    paper.addEventListener('pointerdown',down,true);
    paper.addEventListener('click',e=>{
      if(holdPointer(e))return;
      if(e.shiftKey&&chosen){
        e.preventDefault();
        e.stopPropagation();
      }
    },true);
    document.addEventListener('focusin',e=>{
      if(chosen&&macSidebar.contains(e.target))return;
      if(chosen&&e.target!==field&&!e.target.closest('#stats-panel,#stream-input-recovery,#heading-history,#mac-save-input')&&e.target.closest('input,textarea,dialog,[contenteditable]'))clear();
    },true);
    pageReset.push(clear);
    pageChanged.push(clear);
  });
  return {remember,reveal,rejectCommand,handleCommand,acceptsShortcut,clear,paint,point,select,mountFocus,moveFocus,restore,pending,resolved,get current(){return chosen}};
})();
