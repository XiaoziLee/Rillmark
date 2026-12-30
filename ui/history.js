// Store only the differing span. Entries printed as Markdown can be replayed
// after a mode switch without retaining old DOM nodes or whole document copies.
let recordPictureChange;
const ordinaryHistory=(()=>{
  const undo=[], redo=[];
  const units=entry=>entry.cut.length+entry.add.length+(entry.endings?entry.endings.cut.length+entry.endings.add.length:0);
  let cost=0,lastAction=0;
  resetHooks.push(()=>{undo.length=redo.length=0;cost=0;lastAction=0});
  // Compose the two splices in their common, intermediate Markdown.
  // An escaped pipe expands to two characters and repeated letters can
  // move the minimal diff to the right of the actual caret.
  function typedSpan(prev,at,cut,add,span){
    const a=prev.selection?.after,b=span?.before;
    if(!a||!b||a.start!==b.start||a.cell?.col!==b.cell?.col||!a.cell&&a.end!==b.end||
       !state.text.startsWith(prev.add,prev.at))return;
    const left=Math.min(prev.at,at),right=Math.max(prev.at+prev.add.length,at+cut.length);
    if(state.text.slice(left,right).includes('\n'))return;
    return {at:left,
      cut:state.text.slice(left,prev.at)+prev.cut+state.text.slice(prev.at+prev.add.length,right),
      add:state.text.slice(left,at)+add+state.text.slice(at+cut.length,right)};
  }
  hooks.changes.push((start,end,next,typing)=>{
    if(state.large)return;
    const old=state.text.slice(start,end);
    let a=0, z=0;
    const n=Math.min(old.length,next.length);
    while(a<n&&old[a]===next[a])a++;
    while(z<n-a&&old[old.length-1-z]===next[next.length-1-z])z++;
    // Native input can insert a newline immediately before an identical
    // one. Use its caret to disambiguate a pure insertion or deletion.
    if(fileInfo.endings!==undefined&&a+z===n&&old.length!==next.length){
      const field=active?.field;
      if(field&&field.selectionStart===field.selectionEnd&&field.value===next){
        const caret=field.selectionStart,offset=caret-(next.length-n);
        if(offset>=0&&offset<a&&old.slice(offset+old.length-n)===next.slice(caret)){
          a=offset;z=n-a;
        }
      }
    }
    const cut=old.slice(a,old.length-z), add=next.slice(a,next.length-z), at=start+a;
    hooks.splice.forEach(fn=>fn(at,cut.length,add.length));
    const endings=lineEndings.plan(at,cut,add);
    lineEndings.apply(endings);
    const prev=undo.at(-1), now=performance.now();
    const span=editCommands.history();
    const same=typing&&prev?.typing===typing&&now-lastAction<650;
    const joint=same&&typing!==true&&!prev.endings&&!endings&&typedSpan(prev,at,cut,add,span);
    if(joint){
      cost-=units(prev);
      Object.assign(prev,joint);
      prev.selection.after=span.after;
      cost+=units(prev);
    }else if(same&&typing===true&&!cut&&!prev.cut&&prev.at+prev.add.length===at){
      prev.add+=add;
      // Typing after a table begins with a virtual separator. Undo owns
      // the old cell, but redo must place the caret after the whole word.
      if(prev.selection?.before?.cell&&!prev.selection.after?.cell){
        const end=at+add.length;
        prev.selection.after={start:end,end,direction:'none'};
      }
      if(endings){
        if(prev.endings)prev.endings.add+=endings.add;
        else prev.endings=endings;
      }
    }else{
      undo.push({at,cut,add,typing,endings,selection:span,
        html:active?.htmlSource&&start===active.start&&end===active.end});
    }
    lastAction=now;
    redo.length=0;
    if(!joint)cost+=units({cut,add,endings});
    while((cost>8*1024*1024||undo.length>350)&&undo.length>1){
      const item=undo.shift();
      cost-=units(item);
    }
  });
  recordPictureChange=(text,replay)=>{
    if(state.large||state.readOnly||text===state.text)return;
    replaceRange(0,state.text.length,text);
    undo.at(-1).picture=replay;
  };
  function move(backward,confirmed){
    if(state.large||state.readOnly)return;
    const [from,to]=backward?[undo,redo]:[redo,undo];
    const change=from.at(-1);
    if(!change||confirmed&&confirmed!==change)return;
    change.typing=false;
    const {at,cut,add}=change;
    const [before,after]=backward?[add,cut]:[cut,add];
    if(state.text.slice(at,at+before.length)!==before){
      notify('文档已变更，无法继续撤销');
      return;
    }
    if(change.picture&&!confirmed)return change.picture(backward,textOnly=>{
      if(from.at(-1)!==change||state.readOnly||state.large)return;
      if(textOnly)change.picture=null;
      move(backward,change);
    });
    from.pop();
    // A new edit after Undo branches here, even inside the typing timer.
    if(backward)ordinaryHistory.checkpoint();
    const previous=state.text;
    lineEndings.apply(change.endings,backward);
    state.text=previous.slice(0,at)+after+previous.slice(at+before.length);
    hooks.splice.forEach(fn=>fn(at,before.length,after.length));
    cost+=(backward?-1:1)*units(change);
    to.push(change);
    const span=change.selection?.[backward?'before':'after'];
    const restored=!change.picture&&(
      change.html&&active?.htmlSource&&restoreHTMLChange(previous,at,before.length,after.length,span)||
      backward&&undoParagraph(previous,at,before.length,after.length,span));
    status();
    if(restored)return;
    if(span){
      draw(span.start,span.end,{keepRange:span.end>span.start,historyCell:span.cell});
      editCommands.orient(span.direction);
    }else draw(at+after.length);
  }
  hooks.key.push((e,key,mod)=>{
    if(state.large||!mod||!['z','y'].includes(key)||e.target.closest('dialog, input[type="search"]'))return false;
    e.preventDefault();
    move(key==='z'&&!e.shiftKey);
    return true;
  });
  document.addEventListener('beforeinput',e=>{
    if(state.large||composing||e.isComposing||!paper.contains(e.target)||!['historyUndo','historyRedo'].includes(e.inputType))return;
    e.preventDefault();move(e.inputType==='historyUndo');
  });
  return {checkpoint(){
    const last=undo.at(-1);
    if(last)last.typing=false;
  }};
})();
