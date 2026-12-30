// The selected line is the actual Markdown range in the native field.
// Copy, replacement, IME and undo therefore use normal document offsets.
const macRule=(()=>{
  const enabled=desktop&&window.__rillMac===true;
  const eligible=b=>enabled&&b?.kind==='rule'&&!sourceFragment(b)&&!state.readOnly&&!state.raw;
  function pick(b,still=false){
    if(!eligible(b)||b.start===b.end)return false;
    draw(b.start,b.end,{still,keepRange:true});
    return true;
  }
  if(!enabled)return {pick};
  hooks.mount.push((node,b)=>{
    if(!eligible(b))return;
    node.addEventListener('click',e=>{
      if(!node.isConnected||e.defaultPrevented||composing||pageBusy||switching||!getSelection().isCollapsed)return;
      if(pick(b,true))e.preventDefault();
    });
  });
  function clear(field){
    active.ruleLine.remove();
    active.ruleLine=null;
    active.node.classList.remove('mac-rule-selected');
    field.setAttribute('aria-label','编辑段落');
  }
  function show(field){
    if(!eligible(active.block))return;
    const full=field.value&&field.selectionStart===0&&field.selectionEnd===field.value.length;
    if(active.ruleLine&&(!full||composing))clear(field);
    if(active.ruleText!=null&&field.value!==active.ruleText&&!composing){
      if(active.ruleLine)clear(field);
      active.block.kind='paragraph';
      active.node.classList.replace('rule','paragraph');
      return;
    }
    active.ruleText??=field.value;
    if(!full||active.ruleLine||composing)return;
    const hr=active.ruleLine=document.createElement('hr');
    hr.setAttribute('aria-hidden','true');
    hr.onmousedown=e=>e.preventDefault();
    field.setAttribute('aria-label','已选中分隔线');
    active.node.classList.add('mac-rule-selected');
    active.node.append(hr);
  }
  hooks.update.push(show);
  document.addEventListener('selectionchange',()=>{
    if(active?.ruleLine)show(active.field);
  });
  paper.addEventListener('compositionstart',e=>{
    if(active?.ruleLine&&e.target===active.field)clear(active.field);
  });
  hooks.key.unshift((e,key,mod)=>{
    if(!active?.ruleLine||e.target!==active.field||!eligible(active.block)||composing||e.isComposing||
       e.defaultPrevented||mod||e.shiftKey||e.altKey||pageBusy||switching||streamSelection.current)return false;
    const {field,block,start,end}=active;
    if(field.selectionStart||field.selectionEnd!==field.value.length)return false;
    if(key==='enter'||key==='backspace'||key==='delete'){
      e.preventDefault();
      editCommands.record([start,end,field.selectionDirection],[start,start,'none'],()=>replaceActive(''));
      draw(start);
      return true;
    }
    const left=key==='arrowleft'||key==='arrowup';
    if(!left&&key!=='arrowright'&&key!=='arrowdown')return false;
    const neighbor=state.dense||state.large?flow.adjacent(block,left):blocks[blocks.indexOf(block)+(left?-1:1)];
    if(!neighbor)return false;
    e.preventDefault();
    if(!pick(neighbor)){
      const pos=left?macBlocks.last(neighbor):macBlocks.first(neighbor);
      draw(pos,pos,{left});
    }
    return true;
  });
  return {pick};
})();
