// Always edit the decoded cell, even when the selection includes a pipe
// or an HTML break. Only the grid writer may change the physical row.
const macGridFormat=(()=>{
  const drafts=new WeakMap();
  function draft(input){
    const d=drafts.get(input);
    if(!d)return;
    if(!composing&&(input.value!==d.source||input.selectionStart!==d.at||input.selectionEnd!==d.at)){
      drafts.delete(input);return;
    }
    return d;
  }
  function complete(input){
    const d=drafts.get(input);
    if(!d||d.source===input.value)return;
    drafts.delete(input);
    const edit=macStyle.fill(d,input.value,input.selectionStart,input.selectionEnd);
    if(!edit)return;
    input.value=edit.text;
    input.setSelectionRange(edit.start,edit.end);
  }
  if(desktop&&window.__rillMac===true){
    paper.addEventListener('focusout',event=>drafts.delete(event.target),true);
    paper.addEventListener('keydown',event=>{
      if(event.isComposing||composing||event.metaKey||event.ctrlKey||event.altKey||!draft(event.target))return;
      if(['Tab','Escape','Backspace','Delete'].includes(event.key)){
        event.preventDefault();event.stopPropagation();
      }else if(!/^(Enter|ArrowLeft|ArrowRight|ArrowUp|ArrowDown|Home|End)$/.test(event.key))return;
      drafts.delete(event.target);
      macGridLive.refresh();
    },true);
  }
  const accepts=action=>action==='link'||action==='clear-format'||Object.hasOwn(macStyle.tags,action);
  function context(text){
    if(!active||!text.includes('\\'))return {};
    // Keep coordinates local to the decoded value. Definitions and
    // references come from the same neighboring blocks as in prose.
    active.cellMathShared??=usesMathContext(state.text);
    const local=active.cellMathShared?mathContext(active):{};
    if(!state.large)return local;
    const disk=mathSurroundings(flow.store);
    return {before:disk.before.concat(local.before??[]),after:(local.after??[]).concat(disk.after)};
  }
  function pendingMath(text,prior,input){
    const row=prior?.focus;
    if(!row||!input||prior.legacy!==syntaxFeatures.legacy)return;
    const field={value:text,selectionStart:macGridLines.source(input,input.selectionStart),
      selectionEnd:macGridLines.source(input,input.selectionEnd)};
    const pending=pendingInlineEdit(prior,row,field);
    if(pending)return pending;
    const group=unfinishedInlineGroup(prior,row,text);
    if(!group||field.selectionStart<group.start||field.selectionEnd>group.end)return;
    const delta=group.end-row.end;
    // A missing brace can make the Markdown parser consume a later
    // dollar pair. Both outer slices have already been verified.
    return prior.rows.map(r=>r===row?group:r.start>=row.end?
      {...r,start:r.start+delta,end:r.end+delta}:r);
  }
  function runs(text,inline=state.inline,cache,input){
    let inlineBodies,equations;
    if(inline&&(text.includes('\\(')||text.includes('$'))){
      const paragraph='x '+text+' x',shared=context(text);
      const isolated=cache&&!shared.before?.length&&!shared.after?.length;
      const source=isolated?{text:paragraph,base:2}:undefined;
      // Reuse only if Rust agrees that all Markdown and TeX delimiters
      // still resolve to the same ordered formula bodies.
      equations=pendingMath(text,cache?.prior,input)||
        isolated&&rebaseMathRows(cache.math,source,text.length);
      if(!equations){
        const [group]=call({op:'mathRuns',inline:true,tags:equationTags,
          math:{runs:[paragraph],locate:true,...shared}});
        equations=readInlineRanges(text,{group,base:2});
      }
      if(cache){
        cache.math=isolated?{rows:equations,source}:undefined;
        cache.prior={value:text,legacy:syntaxFeatures.legacy,rows:equations};
      }
      inlineBodies=equations.map(({start,end})=>[start,end]);
    }
    const result=call({op:'gridInline',text,inline,syntax:syntaxFeatures,inlineBodies,
      references:text.includes('[')?inlineReferences(text):undefined})??[];
    let i=0;
    for(const r of result)if(r.tag==='math'){
      const eq=equations?.[i++];
      if(eq?.start===r.body&&eq.end===r.tail){
        r.html=eq.html;
        r.issue=eq.issue;
        r.commandStart=eq.commandStart;
        r.equation=eq;
      }
    }
    return result;
  }
  function word(action,text,at){
    const layout=runs(text,state.inline||action==='inlineMath'),tag=macStyle.tags[action];
    const inside=layout.filter(r=>r.start<at&&at<r.end);
    const existing=inside.findLast(r=>r.tag===tag);
    if(existing){
      const {start,body,tail,end}=existing;
      const pos=start+Math.min(tail-body,Math.max(0,at-body));
      return {text:text.slice(0,start)+text.slice(body,tail)+text.slice(end),start:pos,end:pos};
    }
    if(inside.some(r=>r.glyph||['code','math','image'].includes(r.tag)||at<r.body||at>r.tail))return;
    const range=['bold','italic','strike','underline','code'].includes(action)&&macStyle.wordRange(text,at,layout);
    if(!range)return text.length<=8192?{pending:true}:undefined;
    const [start,end]=range;
    const edit=call({op:'edit',action,text,start,end,value:'mac'});
    const pos=edit.start+at-start;
    return {text:edit.text,start:pos,end:at===0?edit.end:pos};
  }
  function plan(action,text,start,end){
    if(action==='link'){
      if(runs(text).some(r=>r.start<end&&start<r.end&&['image','math','code'].includes(r.tag)))return;
      return call({op:'edit',action,text,start,end,value:'mac',references:inlineReferences(text)});
    }
    if(start===end&&action!=='clear-format')return word(action,text,start);
    if(action==='inlineMath'){
      for(const r of runs(text,true)){
        if(start>=r.end||end<=r.start)continue;
        if(r.tag==='math'){
          if(start===r.body&&end===r.tail||start===r.start&&end===r.end)
            return {text:text.slice(0,r.start)+text.slice(r.body,r.tail)+text.slice(r.end),
              start:r.start,end:r.start+r.tail-r.body};
          return;
        }
        if(r.glyph||r.tag==='image'||r.tag==='code'||start<r.body||end>r.tail)return;
      }
      if(text[start-1]==='$'||text[end]==='$')return;
    }
    const value=action==='clear-format'?clearFormatOptions():'mac';
    return call({op:'edit',action,text,start,end,value});
  }
  function canEdit(input,raw=macGridLines.raw(input)){
    return macGridHistory.owns(input)&&input===document.activeElement&&macGridLines.fresh(input,raw)&&
      !state.raw&&!state.readOnly&&!pageBusy&&!switching&&!composing&&!streamGridSelection.current&&
      !streamSelection.current&&!document.querySelector('dialog[open],#find-panel,#page-search');
  }
  // Wrap in source coordinates: a selected newline may stand for <BR/>
  // or another spelling. Preserve that exact tag through history.
  function pair(input,value,back){
    const text=macGridLines.raw(input);
    const start=macGridLines.source(input,input.selectionStart),end=macGridLines.source(input,input.selectionEnd);
    let edit;
    try{edit=call({op:'edit',action:back?'unpair':'pair',text,start,end,value})}
    catch{return} // Word-internal quotes and escapes use native input.
    const pending=draft(input);
    if(pending){
      edit=macStyle.fill({...pending,source:text,at:start},edit.text,edit.start,edit.end);
      if(!edit)return;
    }
    const change=macGridLines.project(edit.text,edit.start,edit.end,input.selectionDirection);
    if(!active.cellEdit(input,change))return false;
    if(pending)drafts.delete(input);
    macGridLive.refresh();
    return change;
  }
  // Snippet slots are in the native control's coordinates. Replace just
  // the requested TeX, preserving exact break spellings on both sides.
  function snippet(input,row,from,to,insert,value){
    if(!canEdit(input,row.raw)||from<row.start||to>row.end||from>to)return false;
    const a=macGridLines.source(input,from),b=macGridLines.source(input,to);
    const raw=row.raw.slice(0,a)+insert.text+row.raw.slice(b);
    const first=insert.slots[0],offset=a-from;
    try{
      const edit=macGridLines.project(raw,offset+(first?.start??insert.end),
        offset+(first?.end??insert.end),'forward');
      if(edit.value!==value)return false;
      return active.cellEdit?.(input,edit);
    }catch(error){notify(error.message);return false}
  }
  function handle(action){
    const input=document.activeElement;
    if(!accepts(action)||!macGridHistory.owns(input))return false;
    if(composing||switching||pageBusy||state.raw||state.readOnly||streamSelection.current||
       streamGridSelection.current||document.querySelector('dialog[open],#find-panel,#page-search'))return true;
    const text=macGridLines.raw(input);
    const start=macGridLines.source(input,input.selectionStart);
    const end=macGridLines.source(input,input.selectionEnd);
    const direction=input.selectionDirection;
    try{
      const prior=draft(input);
      if(prior){
        drafts.delete(input);
        macGridLive.refresh();
        if(prior.action===action)return true;
      }
      const edit=plan(action,text,start,end);
      if(edit?.pending){
        if(action==='inlineMath')enableInlineMath();
        drafts.set(input,macStyle.intention(action,input.value,input.selectionStart));
        macGridLive.refresh();
        return true;
      }
      if(!edit||edit.text===text)return true;
      const applied=active.cellEdit?.(input,macGridLines.project(edit.text,edit.start,edit.end,direction));
      if(applied&&action==='inlineMath')enableInlineMath();
      macGridLive.refresh();
    }catch(error){notify(error.message)}
    return true;
  }
  return {accepts,handle,runs,draft,complete,canEdit,pair,snippet};
})();
