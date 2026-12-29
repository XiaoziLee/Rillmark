// Match code-block selection. Both the Edit menu and Command-A should
// let the writer replace the expression without removing its delimiters.
hooks.key.push((event,key,mod)=>{
  if(!mod||key!=='a'||event.shiftKey||event.altKey||event.isComposing||
     !desktop||window.__rillMac!==true||state.raw||state.readOnly||switching||pageBusy||
     active?.field!==event.target||active.inlineEquation||streamSelection.current||
     !active.node.querySelector('.mac-equation'))return false;
  const f=active.field,range=equationBounds(f.value);
  if(!range)return false;
  event.preventDefault();
  f.setSelectionRange(range.start,range.end);
  markCaret();
  return true;
});
// The Mac card shares one native textarea with the Markdown source. Keep
// an unselected deletion inside TeX. A deliberate source selection and
// source mode must still allow editing both delimiters.
function macFormulaDelete(event,backwards){
  const f=event.target;
  if(!desktop||window.__rillMac!==true||state.raw||state.readOnly||pageBusy||switching||
     composing||event.isComposing||event.keyCode===229||event.defaultPrevented||!event.cancelable||
     active?.field!==f||f.selectionStart!==f.selectionEnd||active.inlineEquation||
     streamSelection.current||!active.node.querySelector('.mac-equation'))return false;
  const range=equationBounds(f.value);
  if(!range||f.selectionStart!==(backwards?range.start:range.end))return false;
  event.preventDefault();
  // Only the exact empty skeleton can be dismissed with one Backspace.
  // Whitespace, comments and custom fences belong to the author.
  if(backwards&&!event.repeat&&(f.value===displaySource||f.value===bracketSource)){
    const at=active.start,from=at+range.start;
    editCommands.record([from,from,'none'],[at,at,'none'],()=>replaceActive(''));
    draw(at);
  }
  return true;
}
hooks.key.push((event,key,mod)=>{
  if(mod||event.altKey||event.shiftKey||!['backspace','delete'].includes(key))return false;
  return macFormulaDelete(event,key==='backspace');
});
paper.addEventListener('beforeinput',event=>{
  if(/^delete(?:Content|Word|SoftLine|HardLine)(?:Backward|Forward)$/.test(event.inputType))
    macFormulaDelete(event,event.inputType.endsWith('Backward'));
},true);
// At the end of TeX, Command-Return creates a paragraph of its own.
// Preserve the separator before an existing neighbour, including a lone
// newline before an adjacent ATX heading. Never insert into that heading.
function continueAfterFormula(field,bounds,event){
  event.preventDefault();
  if(event.repeat||!event.cancelable||field.selectionStart!==bounds.end||
     field.selectionEnd!==bounds.end||streamSelection.current)return true;
  const at=active.start+bounds.end;
  const end=active.end,tail=state.text.slice(end,end+2);
  const gap=tail.length===2&&tail[0]==='\n'&&tail[1]!=='\n'?'\n\n\n':'\n\n';
  const to=end+2;
  editCommands.record([at,at,'none'],[to,to,'none'],()=>replaceActive(field.value+gap));
  draw(to);
  return true;
}
// Keep interior lines and soft wraps in the native textarea. On Mac
// leave the outer visual row before the next keystroke can reach a
// delimiter. Unmeasurable lines keep native navigation and a postcheck.
hooks.key.push((e,key,mod)=>{
  const advance=desktop&&window.__rillMac===true&&mod&&key==='enter';
  if(e.altKey||e.shiftKey||state.raw||state.readOnly||pageBusy||switching||composing||e.isComposing||
     !advance&&(mod||!['arrowup','arrowdown'].includes(key))||active?.field!==e.target)return false;
  const field=active.field;
  if(sourceFragment(active.block))return false;
  const bounds=equationBounds(field.value);
  if(!bounds)return false;
  if(advance&&e.metaKey&&active.node.querySelector('.mac-equation'))return continueAfterFormula(field,bounds,e);
  if(field.selectionStart!==field.selectionEnd)return false;
  const up=key==='arrowup',start=field.selectionStart;
  const leave=()=>{
    const i=blocks.indexOf(active.block);
    // A retained editor and the next mounted DOM node may be many
    // paragraphs apart after a scroll. Look up the actual adjacent run.
    const neighbor=i<0?null:state.large||state.dense?
      flow.adjacent(active.block,up):blocks[i+(up?-1:1)];
    if(neighbor){
      if(!advance&&start>=bounds.start&&start<=bounds.end&&leaveFormulaAtColumn(field,start,neighbor,up))return;
      const at=up?macBlocks.last(neighbor):macBlocks.first(neighbor);
      draw(at,at,{left:up});
    }else if(advance)finish(true);
    else if((state.large||state.dense)&&flow.store){
      const at=up?active.start:active.end;
      const point=flow.store.point(at);
      const page=point.page+(up?-1:1);
      if((up?at===0:at===state.text.length)&&page>=0&&page<flow.store.total)
        void flow.jump({page,offset:up?Number.MAX_SAFE_INTEGER:0});
      else finish(false);
    }else finish(false);
  };
  if(advance||(up?start<=bounds.start:start>=bounds.end)){
    e.preventDefault();leave();return true;
  }
  if(desktop&&window.__rillMac===true&&active.node.querySelector('.mac-equation')&&
     start>=bounds.start&&start<=bounds.end&&!field.hasAttribute('aria-controls')){
    const edge=up?bounds.start:bounds.end;
    // A hard break between the two offsets always stays in the body.
    const newline=field.value.indexOf('\n',Math.min(start,edge));
    if(newline>=0&&newline<Math.max(start,edge))return false;
    if(sameEditorRow(field,start,edge)){
      e.preventDefault();leave();return true;
    }
  }
  const original=field.value;
  setTimeout(()=>{
    if(active?.field!==field||document.activeElement!==field||original!==field.value||
       e.defaultPrevented||composing||pageBusy||switching||field.selectionStart!==field.selectionEnd)return;
    if(up?field.selectionStart<bounds.start:field.selectionEnd>bounds.end)leave();
  },0);
  return false;
});
scrollPane.addEventListener('click',e=>{
  if(e.target!==scrollPane||!active?.field||sourceFragment(active.block)||!equationBounds(active.field.value)||
      composing||state.raw||pageBusy||switching||!getSelection().isCollapsed)return;
  finish(false);
});
