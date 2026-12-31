// In prose track only the closers we inserted. Typing before an existing delimiter
// in the user's manuscript must not silently advance over it.
const pairSettings={};
function enabledPair(input,selected){
  const kind='([{（【「『《'.includes(input)?'bracket':'"\'“‘'.includes(input)?'quote':
    '*_`=~$'.includes(input)&&selected?'markup':null;
  return kind&&pairSettings[kind]?kind:null;
}
function pairPanel(panel){
  const row=document.createElement('section');
  row.className='theme-options';
  row.setAttribute('role','group');row.setAttribute('aria-label','输入配对');
  const label=document.createElement('span');
  label.textContent='输入配对';row.append(label);
  for(const [kind,text] of [['bracket','括号'],['quote','引号'],['markup','标记']]){
    const key='rillmark.pair.'+kind;
    const button=document.createElement('button');
    button.id='pair-'+kind;button.type='button';button.textContent=text;
    button.title=kind==='markup'?'选中文字后用 *、_、~、=、$ 或反引号包裹':'自动补齐，退格删除空配对';
    let saved=null;
    try{saved=localStorage.getItem(key)}catch{}
    pairSettings[kind]=saved===null?desktop&&window.__rillMac===true&&kind!=='markup':saved==='1';
    button.setAttribute('aria-pressed',String(pairSettings[kind]));
    button.onclick=()=>{
      const next=pairSettings[kind]=!pairSettings[kind];
      button.setAttribute('aria-pressed',String(next));
      try{localStorage.setItem(key,next?'1':'0')}catch{}
    };
    row.append(button);
  }
  panel.append(row);
}
(()=>{
  const sessions=new WeakMap();
  function blockBounds(field,at){
    if(state.raw||streamSelection.current)return;
    const row=active.inlineEquation;
    if(row){
      // Only the confirmed TeX body owns its brackets. A stale preview
      // must never consume prose or the ')' of the closing delimiter.
      const value=field.value,cache=active.inlineCache;
      if(cache?.value===value&&cache.rows.includes(row)&&row.start<=at&&at<=row.end)return row;
      return;
    }
    const block=active.block;
    let bounds;
    if(block.kind==='math'&&!sourceFragment(block))bounds=equationBounds(field.value);
    else if(block.kind==='code'){
      const info=active.macFenceBounds?.();
      if(info)bounds={start:info.body,end:info.bodyEnd};
    }
    if(bounds&&bounds.start<=at&&at<=bounds.end)return bounds;
  }
  // Plan in UTF-16 control coordinates. A cell and the document have
  // different storage and undo paths, but share the same TeX boundaries.
  function bracketStep(text,bounds,at,key,inline){
    const back=key==='Backspace',from=back?at-1:at;
    if(from<bounds.start||at>bounds.end)return;
    if(inline){
      let i=from;
      while(i>bounds.start&&text[i-1]==='\\')i--;
      if((from-i)%2)return;
    }
    if(back){
      if(at<bounds.end&&['()','[]','{}'].includes(text.slice(from,at+1)))
        return {from,to:at+1,text:'',end:from};
      return;
    }
    if(')]}'.includes(key)){
      if(at<bounds.end&&text[at]===key)return {skip:at+1};
      return;
    }
    // Send only the next scalar. Never let an outer delimiter or an
    // adjacent cell decide whether a new group should close.
    const next=at===bounds.end?'':String.fromCodePoint(text.codePointAt(at));
    try{
      const plan=call({op:'edit',action:'block-pair',text:next,start:0,end:0,value:key});
      return {from,to:at,text:plan.text.slice(0,plan.text.length-next.length),end:at+1};
    }catch{/* Before an operand keep native input. */}
  }
  function blockBracket(e,field,at,key){
    const bounds=blockBounds(field,at);
    if(!bounds)return false;
    const edit=bracketStep(field.value,bounds,at,key,!!active.inlineEquation);
    if(!edit)return key!=='Backspace';
    e.preventDefault();
    if(edit.skip){
      field.setSelectionRange(edit.skip,edit.skip);markCaret();styleField();showCaret();
      return true;
    }
    const pos=active.start+at,after=active.start+edit.end;
    editCommands.record([pos,pos,'none'],[after,after,'none'],()=>{
      if(key==='Backspace')return updateSelection({op:'edit',action:'unpair',value:field.value[at-1]});
      field.setRangeText(edit.text,at,at);
      field.setSelectionRange(edit.end,edit.end);
      syncField(false);
    });
    if(key!=='Backspace')showCaret();
    return true;
  }
  function cellBracket(e,field,key){
    const ui=active?.mathUI,at=field.selectionStart;
    if(!ui?.cell||ui.field!==field||ui.last!==field.value||!state.inline||at!==field.selectionEnd||
       !macGridFormat.canEdit(field,ui.cell.raw))return;
    const edit=bracketStep(field.value,ui.cell,at,key,true);
    if(!edit)return;
    if(edit.skip)field.setSelectionRange(edit.skip,edit.skip);
    else{
      const value=field.value.slice(0,edit.from)+edit.text+field.value.slice(edit.to);
      if(!macGridFormat.snippet(field,ui.cell,edit.from,edit.to,{...edit,slots:[]},value))return;
    }
    e.preventDefault();macGridLive.refresh();
  }
  paper.addEventListener('beforeinput',e=>{
    const field=e.target;
    if(e.defaultPrevented||state.readOnly||composing||e.isComposing||!e.cancelable||pageBusy||switching)return;
    if(!pairSettings.bracket&&!pairSettings.quote&&!pairSettings.markup&&!syntaxFeatures.smartTyping)return;
    let key=e.data;
    const back=e.inputType==='deleteContentBackward';
    const typing=e.inputType==='insertText'&&key?.length===1;
    if(!back&&!typing)return;
    const bracket=pairSettings.bracket&&desktop&&window.__rillMac===true&&(back||'()[]{}'.includes(key));
    const cell=field!==active?.field;
    if(cell&&(!desktop||window.__rillMac!==true||!active?.cellEdit||!macGridHistory.owns(field)))return;
    const [start,end]=cell?[field.selectionStart,field.selectionEnd]:selection();
    if(cell&&active.mathUI?.cell&&start===end){
      if(bracket)cellBracket(e,field,back?'Backspace':key);
      return;
    }
    if(!cell&&bracket&&start===end&&blockBracket(e,field,start,back?'Backspace':key))return;
    const pairs=sessions.get(field)||[];
    if(!pairs.length&&(back||!syntaxFeatures.smartTyping&&!enabledPair(key,start!==end)))return;
    if(cell&&!macGridFormat.canEdit(field))return;
    const marker=pairs.findLastIndex(p=>p.remaining===field.value.length-start&&p.at<start&&
      field.value[p.at]===p.open&&field.value.startsWith(p.after,start));
    const expected=pairs[marker];
    // An escaped closer is literal input. Keep the generated delimiter
    // available after the escape in ordinary text.
    if(typing&&start===end&&expected?.after[0]===key&&field.value[start-1]==='\\'){
      let pos=start-1;
      while(pos>0&&field.value[pos-1]==='\\')pos--;
      if((start-pos)%2)return;
    }
    // An apostrophe after a group denotes a prime in TeX. This includes
    // an unfinished inline formula whose second dollar has not been typed.
    if(typing&&start===end&&key==="'"&&!state.raw&&expected?.after[0]!=="'"){
      if(active.mathUI||active.inlineEquation||active.block.kind==='math')return;
      const prefix=start<=32768?field.value.slice(0,start):'';
      if((prefix.includes('$')||prefix.includes('\\(')||prefix.includes('\\['))&&
         !call({op:'smartKey',text:prefix,value:key}))return;
    }
    if(!cell&&typing&&syntaxFeatures.smartTyping&&!state.raw&&start===end&&start<32768&&
        ['"',"'","-","."].includes(key)&&!active.inlineEquation&&
        !['math','code','metadata','html','table'].includes(active.block.kind)){
      const change=call({op:'smartKey',text:field.value.slice(0,start),value:key});
      if(change){
        const {remove,insert}=change;
        if(pairSettings.quote&&'“‘'.includes(insert))key=insert;
        else if(pairSettings.quote&&'”’'.includes(insert)&&expected?.after[0]===insert){
          key=insert;
        }else{
          e.preventDefault();field.setSelectionRange(start-remove,start);format('insert',insert);return;
        }
      }
    }
    if(!back&&start===end&&expected?.after[0]===key&&pairSettings[expected.kind]){
      e.preventDefault();pairs.splice(marker,1);
      if(cell){
        field.setSelectionRange(start+1,start+1);macGridLive.refresh();return;
      }
      if(key===']'&&macAlerts.complete(field,null,true))return;
      field.setSelectionRange(start+1,start+1);markCaret();
      // Skipping the generated closer fires no input event. Collapse the
      // revealed Markdown before the next key or pointer hit.
      if(window.__rillMac===true&&active.node.classList.contains('local-format'))styleField();
      return;
    }
    const input=back?expected?.open:key;
    if(!input)return;
    const kind=enabledPair(input,start!==end);
    if(!kind)return;
    if(back&&(start!==end||expected.at!==start-1))return;
    if(cell){
      try{
        const change=macGridFormat.pair(field,input,back);
        if(change===undefined)return;
        e.preventDefault();
        if(!change)return;
        if(back)pairs.splice(marker,1);
        else{
          const [a,b]=change.selection;
          pairs.push({kind,open:input,at:a-1,remaining:change.value.length-b,
            after:change.value.slice(b,b+41)});
        }
        sessions.set(field,pairs.slice(-32));
      }catch(error){
        // A valid wrap rejected by the row limit must not degrade into
        // replacing the selected text with a single punctuation mark.
        e.preventDefault();notify(error.message);
      }
      return;
    }
    try{
      // The matching closer is inserted by this handler, so there will be
      // no native input event. Commit the pair and the pending style as one
      // edit and track the actual closer inside the new Markdown markers.
      if(!back&&start===end&&macStyle.current(field)){
        const pair=call({op:'edit',action:'pair',value:input,text:field.value,start,end});
        if(macStyle.commit(field,pair)){
          e.preventDefault();
          const caret=field.selectionStart;
          pairs.push({kind,open:input,at:caret-1,remaining:field.value.length-caret,
            after:field.value.slice(caret,caret+41)});
          sessions.set(field,pairs.slice(-32));
          return;
        }
      }
      const prior=field.value.slice(end,end+40),remaining=field.value.length-end+1;
      // A compact diff cannot recover the selected text when wrapping it.
      // Capture both UTF-16 ranges and their direction as one operation.
      const a=active.start+start,b=active.start+end,dir=field.selectionDirection;
      const shift=back?-1:1;
      editCommands.record([a,b,dir],[a+shift,b+shift,dir],
        ()=>updateSelection({op:'edit',action:back?'unpair':'pair',value:input}));
      if(start!==end)editCommands.orient(dir);
      e.preventDefault();
      const stack=sessions.get(field)||[];
      if(back)stack.splice(marker,1);
      else stack.push({kind,open:input,at:start,remaining,after:field.value[field.selectionEnd]+prior});
      sessions.set(field,stack.slice(-32));
    }catch{/* Word-internal quotes and escaped symbols use native input. */}
  });
})();
