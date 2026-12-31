// A literal fragment has an exact source projection. Syntax highlighting
// may split its text into many tokens. A fence marker may be absent from
// the projection at either end. Neither changes the document coordinates.
const streamLiteral=(()=>{
  function bounds(b){
    const {prefix,suffix}=b.literal;
    return [b.start+prefix.length,b.end-suffix.length];
  }
  function point(event,b){
    const [start,end]=bounds(b);
    const code=b.node.querySelector('pre>code');
    if(!code||start>=end)return start;
    const {clientX:x,clientY:y}=event;
    const hit=document.caretPositionFromPoint?.(x,y)??document.caretRangeFromPoint?.(x,y);
    const node=hit?.offsetNode??hit?.startContainer;
    // A click in empty padding still belongs to this fragment.
    const limit=end-Number(state.text[end-1]==='\n');
    if(!node||!code.contains(node))return limit;
    const range=document.createRange();
    range.setStart(code,0);
    range.setEnd(node,hit.offset??hit.startOffset);
    const pos=Math.min(start+range.toString().length,limit);
    return pos-Number(/[\uDC00-\uDFFF]/.test(state.text.charAt(pos)));
  }
  function range(b,from,to){
    const code=b.node.querySelector('pre>code');
    if(!code)return;
    const [base,end]=bounds(b);
    if(from>=end||to<=base)return;
    const walk=document.createTreeWalker(code,NodeFilter.SHOW_TEXT);
    let cursor=base,range;
    while(walk.nextNode()){
      const node=walk.currentNode,next=cursor+node.length;
      if(!range&&from<next){
        range=document.createRange();
        range.setStart(node,Math.max(0,from-cursor));
      }
      if(range&&to<=next){
        range.setEnd(node,to-cursor);
        return range;
      }
      cursor=next;
    }
    if(range)range.setEnd(code,code.childNodes.length);
    return range;
  }
  function select(b){
    if(!b.node.querySelector('.fragment-tools'))return false;
    const [start,end]=bounds(b);
    // Preserve a physical line separator on replacement, especially
    // before a closing fence or another complete line in the next run.
    const stop=end-Number(end>start&&state.text[end-1]==='\n');
    if(start>stop)return false;
    if(active?.block!==b)draw(start,stop,{keepRange:true,left:start===b.end});
    else{
      const {field}=active;
      field.focus({preventScroll:true});
      field.setSelectionRange(start-b.start,stop-b.start);
      markCaret();
      showCaret();
    }
    return true;
  }
  function canContinue(b,field){
    const {prefix,suffix,continued}=b.literal;
    const {selectionStart:start,selectionEnd:end,value}=field;
    const right=value.length-suffix.length;
    // A physical line that starts outside this fragment has no local
    // indentation. Leave plain Enter available in that line and markers.
    return start>=prefix.length&&end<=right&&(!suffix||end<right)&&
      value.startsWith(prefix)&&value.endsWith(suffix)&&
      (!continued||value.slice(0,start).includes('\n'));
  }
  function edit(b,text,start,end,action){
    const {prefix,suffix,continued,indent}=b.literal;
    const left=prefix.length,right=text.length-suffix.length;
    if(!text.startsWith(prefix)||!text.endsWith(suffix)||left>right)
      throw Error('代码围栏已改变，请重新进入片段');
    if(end<left||start>=right)return;
    const body=text.slice(left,right);
    const a=Math.max(0,start-left),z=Math.min(end,right)-left;
    if(continued&&!body.slice(0,a).includes('\n'))
      throw Error('行首位于上一片段，请从行首调整缩进');
    const result=call({op:'fenceFragment',text:body,start:a,end:z,action,left:prefix,
      value:codePreferences.widthFor(b.literal.language),base:indent});
    return {text:prefix+result.text+suffix,
      start:start<left?start:left+result.start,
      end:end>right?end+result.text.length-body.length:left+result.end};
  }
  function syncWrap(node,language){
    codePreferences.tabSize(node,language);
    const scroll=codePreferences.wrap==='scroll';
    node.classList.toggle('fragment-scroll',scroll);
    if(desktop&&window.__rillMac===true)node.classList.toggle('fence-scroll',scroll);
  }
  function controls(node,b){
    if(b.kind!=='code'||!b.literal)return;
    const {language,prefix,suffix}=b.literal;
    const {field}=active?.block===b?active:{};
    // Never infer new marker boundaries while an author edits a marker.
    // Escape and re-render will project it afresh.
    const valid=!field||field.value.startsWith(prefix)&&field.value.endsWith(suffix)&&
      field.value.length>=prefix.length+suffix.length;
    const existing=node.querySelector('.fragment-tools');
    if(!valid){
      (existing?.closest('details')??existing)?.remove();
      node.classList.remove('mac-code-part','mac-code-first','mac-code-last');
      return;
    }
    if(existing)return;
    syncWrap(node,language);
    const bar=document.createElement('div');
    bar.className='fragment-tools';
    bar.dataset.label=(language||'代码')+' · 片段';
    bar.setAttribute('role','group');
    bar.setAttribute('aria-label',bar.dataset.label);
    bar.onclick=e=>e.stopPropagation();
    const action=(label,run,whole=false)=>{
      const button=document.createElement('button');
      button.type='button';
      button.textContent=label;
      button.onmousedown=event=>event.preventDefault();
      button.onclick=()=>{
        if(composing||switching||pageBusy||!bar.isConnected)return;
        const [start,end]=bounds(b);
        if(whole||end>start)run(start,end);
        else notify('此段代码为空');
      };
      bar.append(button);
      return button;
    };
    action('复制此段',(start,end)=>copyAs('markdown',state.text.slice(start,end-Number(state.text[end-1]==='\n'))));
    if(b.literal.codeOrigin)action('复制整块代码',()=>streamCodeCopy.open(b),true);
    if(!state.readOnly)action('选择此段',()=>select(b));
    if(desktop&&window.__rillMac===true){
      node.classList.add('mac-code-part');
      node.classList.toggle('mac-code-first',!!prefix);
      const store=flow.store;
      const last=!!suffix||b.end===state.text.length&&store.pieces.at(-1).page===store.total-1;
      node.classList.toggle('mac-code-last',last);
      if(!last)return partMenu(node,bar);
    }
    node.append(bar);
  }
  // Internal run boundaries have no place in the writing surface. Keep
  // their local commands available in the margin without occupying a row.
  function partMenu(node,bar){
    const menu=document.createElement('details'),button=document.createElement('summary');
    menu.className='mac-code-menu';
    button.textContent='⋯';
    button.title=bar.dataset.label+'操作';
    button.setAttribute('aria-label',button.title);
    menu.append(button,bar);
    menu.onclick=e=>{
      e.stopPropagation();
      if(e.target.closest('button'))menu.open=false;
    };
    menu.onkeydown=e=>{
      if(e.key!=='Escape'||!menu.open||e.isComposing)return;
      e.preventDefault();e.stopPropagation();
      menu.open=false;
      button.focus({preventScroll:true});
    };
    menu.onfocusout=e=>{if(e.relatedTarget&&!menu.contains(e.relatedTarget))menu.open=false};
    node.prepend(menu);
  }
  if(desktop&&window.__rillMac===true){
    document.addEventListener('pointerdown',e=>{
      for(const menu of paper.querySelectorAll('.mac-code-menu[open]'))
        if(!menu.contains(e.target))menu.open=false;
    },true);
  }
  hooks.mount.push(controls);
  hooks.update.push(field=>{
    if(active.block.kind!=='code'||!active.block.literal)return;
    field.className='';
    active.node.classList.remove('heading');
    controls(active.node,active.block);
  });
  return {point,range,select,edit,canContinue,syncWrap};
})();
