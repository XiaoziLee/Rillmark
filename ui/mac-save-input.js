// A live save briefly freezes the old page map while Rust commits a rename.
// Keep one native text input outside the inert paper. It owns only the focused
// field, never the whole manuscript. The reply can move that field to a new
// page, so apply the changes relative to the trusted selection, not a search.
const macSaveInput=(()=>{
  let current;
  function begin(cell,remote,away){
    const owner=away?.owner??active;
    const original=cell||remote?document.activeElement:owner?.field;
    if(window.__rillMac!==true||state.readOnly||!original||original!==document.activeElement||
       !original.matches(cell?'.grid-editor :is(input,textarea.mac-grid-lines)':'textarea')||original.readOnly||original.disabled)return;
    // The selection control contains a sentinel, never the selected source.
    // Start with an empty replacement. An unconfirmed IME cancellation must
    // not be interpreted as a request to delete a multi-page selection.
    if(remote&&original.id!=='stream-selection')return;
    const value=remote?'':original.value,start=remote?0:original.selectionStart,end=remote?0:original.selectionEnd;
    if(!remote&&value!==(cell?cell.value:(away?.text??state.text).slice(owner.start,owner.end)))return;
    const direction=original.selectionDirection,at=remote?0:owner.start+start;
    const literal=remote||state.raw||['code','metadata'].includes(owner.block.kind);
    let deleteSelection=false;
    const f=document.createElement(original.localName);
    f.autocomplete='off';
    f.id='mac-save-input';f.spellcheck=false;f.autocapitalize='off';
    f.setAttribute('aria-label','保存期间继续编辑');
    const rect=original.getBoundingClientRect(),style=getComputedStyle(original);
    Object.assign(f.style,{position:'fixed',left:rect.left+'px',top:rect.top+'px',
      width:rect.width+'px',height:rect.height+'px',font:style.font,lineHeight:style.lineHeight,
      fontFamily:style.fontFamily,fontSize:style.fontSize,fontWeight:style.fontWeight,
      padding:style.padding,letterSpacing:style.letterSpacing,textIndent:style.textIndent,
      whiteSpace:style.whiteSpace,overflowWrap:style.overflowWrap,tabSize:style.tabSize,
      color:'var(--ink)',background:'var(--paper)',zIndex:'4',opacity:'0'});
    if(remote||away)Object.assign(f.style,{left:'max(1em, calc(50% - 14em))',top:'auto',bottom:'3em',
      width:'min(28em, 90vw)',height:'3em',border:'1px solid var(--line)',padding:'.5em'});
    f.value=value;
    let marked=null,finish;
    const input=current={at,apply,settle,request,get requested(){return !!requested||waitForCommit},get marked(){return !!marked}}; // active until rebase or explicit recovery
    function settle(action){
      if(marked){finish=action;return}
      action();
    }
    f.addEventListener('compositionstart',()=>{marked={}});
    f.addEventListener('compositionend',()=>{
      // The final input may follow compositionend in this same task.
      const session=marked;
      setTimeout(()=>{
        if(current!==input||marked!==session)return;
        marked=null;
        if(waitForCommit)request();
        const next=finish;finish=null;next?.();
      },0);
    });
    f.oninput=()=>{f.style.opacity='1'};
    f.addEventListener('beforeinput',e=>{
      if(marked||e.isComposing||!e.cancelable||f.selectionStart!==f.selectionEnd)return;
      const back=e.inputType==='deleteContentBackward';
      if(!back&&e.inputType!=='deleteContentForward')return;
      if(remote&&!f.value){deleteSelection=true;e.preventDefault();return}
      const hit=graphemeAt(f.value,f.selectionStart-(back?1:0));
      if(!hit||hit[1]-hit[0]===1)return;
      e.preventDefault();f.setRangeText('',...hit,'start');f.style.opacity='1';
    });
    f.onkeydown=e=>{
      if((e.metaKey||e.ctrlKey)&&!e.altKey&&e.key.toLowerCase()==='s'){
        e.preventDefault();
        if(!e.shiftKey)request();
        else notify('请在本次保存完成后再另存为');
        return;
      }
      if(shortcutTextInput(e)||marked||e.metaKey||e.ctrlKey||e.altKey)return;
      if(remote&&!f.value&&['Backspace','Delete'].includes(e.key)){
        deleteSelection=true;e.preventDefault();return;
      }
      if(e.key==='Tab'||e.key==='Enter'){
        e.preventDefault();
        if(cell){notify('请在表格保存完成后再切换单元格');return}
        if(e.key==='Enter'&&!e.shiftKey&&!literal){
          const plan=call({op:'enter',text:f.value,start:f.selectionStart,end:f.selectionEnd});
          f.value=plan.text;f.setSelectionRange(plan.start,plan.end);
        }else f.setRangeText(e.key==='Enter'?'\n':'\t',f.selectionStart,f.selectionEnd,'end');
        f.style.opacity='1';
      }
    };
    for(const event of ['keydown','beforeinput','input','paste','cut','compositionstart','compositionend'])
      f.addEventListener(event,e=>e.stopPropagation());
    document.body.append(f);f.focus({preventScroll:true});
    f.setSelectionRange(start,end,direction);f.scrollTop=original.scrollTop;
    function fieldEdit(pos,text,a,b){
      // Keep repeated characters anchored to the real caret. Never splice
      // through a UTF-16 surrogate or through an unverified window edge.
      let l=0,r=0;
      while(l<Math.min(start,a)&&value[l]===text[l])l++;
      while(r<Math.min(value.length-end,text.length-b)&&value.at(-1-r)===text.at(-1-r))r++;
      if(l&&/[\udc00-\udfff]/.test(value.charAt(l)))l--;
      if(r&&/[\udc00-\udfff]/.test(value.charAt(value.length-r)))r--;
      const base=pos-start,from=base+l,to=base+value.length-r;
      const old=value.slice(l,value.length-r),insert=text.slice(l,text.length-r);
      // Even a zero-width insertion must agree with the overlap between
      // the old paragraph and the newly mounted window on both sides.
      const left=Math.max(0,-base),right=Math.min(value.length,state.text.length-base);
      if(pos==null||from<0||to>state.text.length||state.text.slice(from,to)!==old||
          state.text.slice(base+left,base+right)!==value.slice(left,right)||
          !state.large||state.readOnly||switching||pageBusy)return;
      return {base,from,to,insert};
    }
    // Snapshot the marked field only after the IME has committed. If typing
    // continues after the shortcut, the last requested text is no longer
    // the visible text when Rust replies.
    let requested,waitForCommit=false;
    function request(){
      if(marked){waitForCommit=true;return}
      requested={text:f.value,a:f.selectionStart,b:f.selectionEnd,deleteSelection};
      waitForCommit=false;
    }
    function project(pos,point){
      if(pos==null||!state.large||state.readOnly||pageBusy||switching)return;
      const edits=new Map(pageEdits);
      const {text,a,b}=point;
      if(text===value&&!point.deleteSelection)return [...edits.values()];
      if(remote){
        const item=streamSelection.current;
        if(item?.store!==flow.store||item.data?.text!==remote.text||item.span.direction!==remote.direction)return;
        restoreEdits(edits,streamCut.plan(item.data,text).changes,'after');
      }else{
        // Apply to an isolated view of the very same page entries. Neither
        // a draft nor an undo step is generated for this intermediate text.
        const store=createStreamStore(fileInfo,edits);
        store.bind(flow.store.pieces.map(p=>p.entry));
        if(store.text!==state.text)return;
        if(cell){
          const target=streamGridPath.capture(true);
          if(!target||target.source!==cell.source||target.col!==cell.col||
              target.wholeRow!==cell.wholeRow||target.value!==value)return;
          const from=store.local(target.point);
          if(from==null||state.text.slice(from,from+target.source.length)!==target.source)return;
          const action=target.wholeRow==null?'setFragmentCell':'setCell';
          const next=call({op:'grid',action,text:target.source,row:target.wholeRow,col:target.col,value:text});
          store.edit(from,from+target.source.length,next.source);
        }else{
          const plan=fieldEdit(pos,text,a,b);
          if(!plan)return;
          store.edit(plan.from,plan.to,plan.insert);
        }
      }
      return [...edits.values()];
    }
    function apply(pos,ok){
      if(input!==current)return;
      const text=f.value,a=f.selectionStart,b=f.selectionEnd,dir=f.selectionDirection;
      current=null;f.remove();
      const changed=text!==value||deleteSelection;
      const separate=requested&&(requested.text!==text||requested.deleteSelection!==deleteSelection);
      let checkpoint;
      if(ok&&separate){
        try{checkpoint=project(pos,requested)}
        catch{ /* Keep the final input intact even when the save point cannot be verified. */ }
      }
      const moved=a!==start||b!==end||a!==b&&dir!==direction;
      input.continued=changed||moved;
      function recover(reason,backup=text){
        status();input.notice?.(false);
        if(changed)streamInput.recover(reason,backup);
      }
      function done(){
        status();
        input.notice?.(true);
        if(changed)flushDraft();
        if(!ok)return;
        if(separate)input.repeat(checkpoint);
        else if(!requested)input.after?.();
        else if(dirty)queueMicrotask(()=>saveFile());
      }
      if(remote){
        const item=streamSelection.current;
        const valid=pos!=null&&item?.data&&item.store===flow.store&&item.data.text===remote.text&&
          item.span.direction===remote.direction&&!state.readOnly&&!pageBusy&&!switching;
        if(changed){
          if(!valid)return recover('未能核实跨页选区，已取消替换');
          try{streamCut.commit(item,text)}
          catch(error){return recover(error.message)}
        }else if(!ok&&original.isConnected)original.focus({preventScroll:true});
        return done();
      }
      if(!changed&&!moved){
        if(!ok&&original.isConnected)original.focus({preventScroll:true});
        return done();
      }
      if(away&&!ok){
        if(original.isConnected)original.focus({preventScroll:true});
        if(original!==flow.parkedField||!flow.resumeField())
          return recover('无法确认保存前的输入位置，已保留编辑段落',text||value);
      }
      if(cell){
        // Always pass decoded values back through the normal Rust cell
        // writer. Markdown escapes, padding and adjacent pipes belong to it.
        const target=document.activeElement,restored=pos!=null&&!pageBusy&&!state.readOnly&&
          !switching&&active?.node.contains(target)&&target.matches('.grid-editor :is(input,textarea.mac-grid-lines)')&&
          target.value===value&&Number(target.dataset.col)===cell.col&&
          (cell.wholeRow==null?active.fragmentCell?.input===target:Number(target.dataset.row)===cell.wholeRow);
        if(restored&&changed){
          pageHistory.checkpoint();
          macGridHistory.remember(target);
          target.value=text;
          target.setSelectionRange(a,b,dir);
          target.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertReplacementText',data:text}));
          pageHistory.checkpoint();
        }
        if(!restored||target.value!==text)return recover('无法确认保存后的单元格，已保留输入',text||value);
        target.setSelectionRange(a,b,dir);
        return done();
      }
      const plan=fieldEdit(pos,text,a,b);
      if(!plan)return recover('无法确认保存后的插入位置，已保留编辑段落',text||value);
      const {base,from,to,insert}=plan;
      const before=[pos,pos+end-start,direction],after=[base+a,base+b,dir];
      if(changed){
        pageHistory.checkpoint();
        editCommands.record(before,after,()=>replaceRange(from,to,insert));
      }
      draw(after[0],after[1],{direction:dir,keepRange:a!==b});
      editCommands.orient(dir);
      done();
    }
    return input;
  }
  return {begin,get current(){return current}};
})();
