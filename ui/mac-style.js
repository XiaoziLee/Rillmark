// An empty format is an editing intention, never a placeholder word or
// a row of stars in the file. Let WebKit own marked text until it commits.
const macStyle=(()=>{
  const mac=desktop&&window.__rillMac===true;
  const tags={bold:'strong',italic:'em',strike:'del',underline:'u',mark:'mark',
    code:'code',inlineMath:'math',sup:'sup',sub:'sub',kbd:'kbd',comment:'comment'};
  function current(field){
    const draft=active?.draftStyle;
    if(!draft||!field||field!==active.field)return;
    if(!composing&&(draft.source!==field.value||draft.at!==field.selectionStart||
        draft.at!==field.selectionEnd)){
      delete active.draftStyle;return;
    }
    return draft;
  }
  function redraw(){
    styleField();markCaret();showCaret();
  }
  function cancel(){
    delete active.draftStyle;
    redraw();
  }
  function wrap(action,text){
    return call({op:'edit',action,text,start:0,end:text.length,value:'mac'});
  }
  function intention(action,source,at){
    const pair=wrap(action,'x');
    return {action,source,at,left:pair.text.slice(0,pair.start),right:pair.text.slice(pair.end)};
  }
  function wordRange(source,at,runs,a=0,b=source.length){
    for(const r of runs??[]){
      if(r.end<=at)a=Math.max(a,r.end);
      else if(at<=r.start)b=Math.min(b,r.start);
      else if(r.body<=at&&at<=r.tail){a=Math.max(a,r.body);b=Math.min(b,r.tail)}
      else return;
    }
    if(b<=a||b-a>8192)return;
    const range=call({op:'formatWord',text:source.slice(a,b),start:at-a});
    if(!range)return;
    return [a+range[0],a+range[1]];
  }
  function word(source,at){
    const block=active.block,plan=macBlocks.describe(source,block);
    const row=plan&&macBlocks.visible(plan).find(r=>r.body<=at&&at<=r.end);
    if(plan&&!row)return;
    const layout=active.inlineLayout;
    const range=wordRange(source,at,layout?.source===source?layout.runs:null,row?.body,row?.end);
    if(!range)return;
    const [left,right]=range;
    // Do not treat a virtual cut through a word as its boundary.
    if(state.large||state.dense){
      const pieces=flow.store.pieces;
      if(!left&&!active.start&&pieces[0].page)return;
      if(right===source.length&&active.end===state.text.length&&pieces.at(-1).page+1<flow.store.total)return;
      if(!left&&active.start&&state.text[active.start-1]!=='\n'||
         right===source.length&&active.end<state.text.length&&state.text[active.end]!=='\n')return;
    }
    return [left,right];
  }
  function replace(text,start,end=start){
    const field=active.field,base=active.start;
    const before=[base+field.selectionStart,base+field.selectionEnd,field.selectionDirection];
    const after=[base+start,base+end,field.selectionDirection];
    delete active.draftStyle;
    editCommands.record(before,after,()=>replaceActive(text));
    field.value=text;field.focus({preventScroll:true});
    field.setSelectionRange(start,end,after[2]);
    redraw();
  }
  function formatWord(action,source,at){
    const range=word(source,at);
    if(!range)return false;
    const [from,to]=range;
    let edit;
    try{edit=call({op:'edit',action,text:source,start:from,end:to,value:'mac'})}
    catch(error){notify(error.message);return true}
    // The first word at the very start is selected by the Mac editor.
    // In all other positions typing resumes at the same character.
    const caret=edit.start+at-from;
    replace(edit.text,caret,at===0?edit.end:caret);
    return true;
  }
  function start(action){
    if(!mac||!Object.hasOwn(tags,action)||state.raw||state.readOnly||pageBusy||switching||composing||
       !active?.field||active.block.literal||!['paragraph','heading','list','quote'].includes(active.block.kind))return false;
    const f=active.field,source=f.value,at=f.selectionStart;
    if(at!==f.selectionEnd)return false;
    const draft=current(f);
    if(draft?.action===action){cancel();return true}
    const layout=active.inlineLayout;
    const run=layout?.source===source&&layout.runs?.findLast(r=>r.tag===tags[action]&&r.start<at&&at<r.end);
    if(run){
      const offset=Math.max(0,Math.min(run.tail,at)-run.body);
      replace(source.slice(0,run.start)+source.slice(run.body,run.tail)+source.slice(run.end),run.start+offset);
      return true;
    }
    if(active.inlineEquation||layout?.source===source&&layout.runs?.some(r=>
        r.start<at&&at<r.end&&(r.tag==='code'||r.tag==='math'||r.tag==='a'&&at>r.tail)))return true;
    if(source.length>8192||f.getAttribute('aria-controls')==='emoji-list')return false;
    if(['bold','italic','strike','underline','code'].includes(action)&&formatWord(action,source,at))return true;
    // Ask the Rust formatter for both delimiters, including asymmetric
    // tags. CSS supplies the hints so they cannot enter copied content.
    f.focus({preventScroll:true});
    active.draftStyle=intention(action,source,at);
    redraw();
    return true;
  }
  function preview(caret,draft){
    if(!draft)return;
    for(const [side,text] of [['before',draft.left],['after',draft.right]]){
      const mark=document.createElement('span');
      mark.className='mac-style-hint';mark.dataset.marker=text;caret[side](mark);
    }
  }
  function plan(field,text,start,end){
    const draft=active?.draftStyle;
    if(!draft||field!==active.field||text===draft.source)return;
    delete active.draftStyle;
    return fill(draft,text,start,end);
  }
  function fill(draft,text,start,end){
    const {action,source,at}=draft;
    const until=at+text.length-source.length;
    if(until<=at||start<at||end>until||!text.startsWith(source.slice(0,at))||
       !text.endsWith(source.slice(at)))return;
    const inserted=text.slice(at,until);
    if(/[\r\n]/.test(inserted)||!inserted.trim()&&inserted!=='\t')return;
    let edit;
    try{edit=wrap(action,inserted)}catch{return}
    if(edit.text.slice(edit.start,edit.end)!==inserted)return;
    return {at,text:text.slice(0,at)+edit.text+text.slice(until),
      start:start+edit.start,end:end+edit.start};
  }
  function commit(field,proposal){
    const result=proposal?plan(field,proposal.text,proposal.start,proposal.end):
      plan(field,field.value,field.selectionStart,field.selectionEnd);
    if(!result)return false;
    const at=active.start+result.at;
    field.value=result.text;
    field.setSelectionRange(result.start,result.end);
    editCommands.record([at,at,'none'],[active.start+result.start,active.start+result.end,'none'],()=>syncField(false));
    return true;
  }
  hooks.key.unshift((e,key,mod)=>{
    if(!active?.draftStyle||active.field!==e.target||!current(e.target)||mod||e.altKey)return false;
    if(key==='tab'&&!macInlineTab.formats&&!e.shiftKey){
      const field=active.field,at=field.selectionStart;
      if(!macBlocks.describe(field.value,active.block)?.rows.some(r=>r.width)){
        const next=call({op:'edit',action:'insert',text:field.value,value:'\t',start:at,end:at});
        if(commit(field,next)){e.preventDefault();return true}
      }
    }
    if(['tab','escape','backspace','delete'].includes(key)){
      e.preventDefault();cancel();return true;
    }
    if(['enter','arrowleft','arrowright','arrowup','arrowdown','home','end'].includes(key))cancel();
    return false;
  });
  paper.addEventListener('focusout',e=>{
    if(active?.draftStyle&&active.field===e.target&&!composing)delete active.draftStyle;
  });
  return {start,current,preview,commit,wordRange,tags,intention,fill};
})();
