// A command can outpace the native page reader. Give the input method a
// real, separate field until the requested caret exists. Never replay on
// the old field, on a different document, or before an IME commit.
const macReadInput=(()=>{
  let current;
  function start(step){
    if(current||!state.large||!desktop||window.__rillMac!==true||composing||pageBusy||
       switching||state.raw||state.readOnly||streamSelection.current)return;
    const store=flow.store,source=state.text,origin=document.activeElement;
    const field=document.createElement('textarea'),actions=[];
    if(step)actions.push({key:step});
    field.id='mac-read-input';
    field.setAttribute('aria-label','等待读取目标位置');
    field.spellcheck=false;
    const rect=scrollPane.getBoundingClientRect();
    Object.assign(field.style,{position:'fixed',left:rect.left+24+'px',top:rect.top+36+'px',
      width:'1px',height:'1px',padding:0,border:0,opacity:0,pointerEvents:'none'});
    const job=current={field,cancel,wait,claim,finish};
    let marked,resolve,claimed,stopped;
    function begin(){
      if(!marked)flush();
      marked??=new Promise(done=>resolve=done);
    }
    function end(){
      resolve?.();marked=resolve=null;
    }
    function wait(){return marked}
    function flush(){
      if(field.value)actions.push({text:field.value});
      field.value='';
    }
    function drop(){
      current=null;
      field.remove();
      end();
    }
    function cancel(){
      if(current!==job||marked)return;
      stopped=true;
      drop();
      if(origin.isConnected)origin.focus({preventScroll:true});
      notify('已取消跳转和等待读取的输入');
    }
    function claim(){
      if(current!==job||field!==document.activeElement||marked||flow.store!==store||
         state.text!==source||state.readOnly||state.raw||pageBusy||switching)return false;
      claimed=true;
      flush();drop();
      return true;
    }
    function finish(ok){
      if(stopped)return;
      if(current===job){
        flush();drop();
        if(origin.isConnected&&document.activeElement===document.body)origin.focus({preventScroll:true});
      }
      if(!claimed||!ok||store!==flow.store){
        if(actions.length||job.save!=null)recover('目标位置未读入，未应用输入或保存',actions);
        return;
      }
      for(let i=0;i<actions.length;i++){
        if(!apply(actions[i]))return recover('目标位置无法继续编辑，已停止输入和保存',actions.slice(i));
      }
      if(job.save!=null)saveFile(job.save);
    }
    field.addEventListener('compositionstart',begin);
    field.addEventListener('compositionend',event=>{
      // WebKit may confirm the final value after compositionend.
      const ticket=resolve;
      setTimeout(()=>{
        if(!ticket||resolve!==ticket)return;
        if(!field.value&&event.data)field.value=event.data;
        end();
      },0);
    });
    field.addEventListener('keydown',event=>{
      const {key,metaKey,ctrlKey,altKey,shiftKey}=event;
      if((metaKey||ctrlKey)&&!altKey&&key.toLowerCase()==='s'){
        event.preventDefault();event.stopPropagation();saveFile(shiftKey);return;
      }
      if(marked||event.isComposing||event.keyCode===229)return;
      if(key==='Escape'||(metaKey||ctrlKey)&&!altKey&&!shiftKey&&key.toLowerCase()==='z'){
        event.preventDefault();event.stopPropagation();cancel();return;
      }
      if(metaKey||ctrlKey||altKey||!['Backspace','Delete','Enter','Tab','ArrowRight','ArrowLeft','ArrowUp','ArrowDown'].includes(key))return;
      event.preventDefault();event.stopPropagation();
      flush();actions.push({key,shiftKey});
    });
    field.addEventListener('beforeinput',event=>{
      if(!marked&&event.cancelable&&event.inputType==='historyUndo'){
        event.preventDefault();cancel();
      }
    });
    document.body.append(field);
    field.focus({preventScroll:true});
    return job;
  }
  function recover(reason,rest){
    const value=rest.map(a=>a.text??(a.key==='Enter'?'\n':a.key==='Tab'?'\t':'')).join('');
    streamInput.recover(reason,value);
  }
  function apply({text,key,shiftKey}){
    const field=document.activeElement;
    if(pageBusy||composing||switching||state.readOnly||field.readOnly||field.disabled||
       field!==active?.field&&!field.matches('.grid-editor :is(td,th) :is(input,textarea.mac-grid-lines)'))return false;
    const arrow=key?.startsWith('Arrow');
    const from=arrow&&active?.start+field.selectionStart;
    if(key&&!field.dispatchEvent(new KeyboardEvent('keydown',{key,shiftKey,bubbles:true,cancelable:true})))
      return !arrow||!current&&!!active?.field&&active.start+active.field.selectionStart!==from;
    if(arrow){
      // A synthetic key has no browser default. After the pages join,
      // a soft newline can be inside the same plain textarea. Measure
      // just those two lines, using the normal editor's column helpers.
      if(shiftKey||field!==active?.field)return false;
      const left=key==='ArrowLeft',value=field.value,pos=field.selectionStart;
      let at;
      if(left||key==='ArrowRight'){
        at=graphemeAt(value,pos-Number(left))?.[left?0:1];
      }else{
        const up=key==='ArrowUp';
        const line=pos?value.lastIndexOf('\n',pos-1)+1:0;
        const nl=up?line-1:value.indexOf('\n',pos);
        if(nl<0)return false;
        const column=sourceColumn(field,line);
        if(Number.isFinite(column))at=edgeCodePosition(field,up?0:nl+1,up?nl:value.length,up,column);
      }
      if(at==null||at===pos)return false;
      field.setSelectionRange(at,at);markCaret();styleField();showCaret();
      return true;
    }
    const back=key==='Backspace';
    if(key&&!back&&key!=='Delete')return false;
    const inputType=!key?'insertText':back?'deleteContentBackward':'deleteContentForward';
    const data={inputType,data:text??null,bubbles:true};
    if(!field.dispatchEvent(new InputEvent('beforeinput',{...data,cancelable:true})))return true;
    if(document.activeElement!==field)return false;
    let a=field.selectionStart,b=field.selectionEnd;
    if(key&&a===b){
      const range=graphemeAt(field.value,back?a-1:a);
      if(!range)return true;
      [a,b]=range;
    }
    field.setRangeText(text??'',a,b,'end');
    field.dispatchEvent(new InputEvent('input',data));
    return true;
  }
  return {start,get current(){return current}};
})();
