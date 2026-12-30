// Mac code has two vertical stops: the visible source and its language.
// The textarea still owns all moves within the body, including soft wraps.
let enterMacCode;
function installMacCodeArrows(layout){
  let passage;
  const clear=()=>{passage=null};
  resetHooks.push(clear);
  for(const name of ['pointerdown','input','compositionstart','resize'])window.addEventListener(name,clear,true);
  document.addEventListener('keydown',e=>{
    if(!['ArrowUp','ArrowDown'].includes(e.key)||e.shiftKey||e.metaKey||e.ctrlKey||e.altKey)clear();
  },true);
  function adjacent(block,up){
    if(state.large||state.dense)return flow.adjacent(block,up);
    const i=blocks.indexOf(block);
    if(i>=0)return blocks[i+(up?-1:1)];
  }
  function language(fromBelow){
    const bar=active?.node?.querySelector('.fence-tools');
    bar?.editLanguage(up=>{
      if(up)showCaret();
      else leave(false);
    },fromBelow);
  }
  function leave(up,vertical=true){
    if(!active?.field||active.block.kind!=='code')return;
    const neighbor=adjacent(active.block,up);
    if(!neighbor){
      // Arrow keys must never insert a paragraph at EOF. A paged window
      // may end before the document does, so use the normal page jump.
      if(state.large){
        const {pieces,total}=flow.store,page=up?pieces[0].page-1:pieces.at(-1).page+1;
        if(page>=0&&page<total)return flow.jump({page,offset:up?Number.MAX_SAFE_INTEGER:0});
      }
      return showCaret();
    }
    if(macRule.pick(neighbor)||enterMacCode(neighbor,up,vertical))return;
    const {field,block}=active,at=field.selectionStart;
    const pos=up?macBlocks.last(neighbor):macBlocks.first(neighbor);
    draw(pos,pos,{left:up});
    // Retain only a reversible trip through the adjacent paragraph.
    // An intervening click, edit or unrelated movement drops the anchor.
    if(active?.field){
      passage=new WeakMap();
      passage.set(active.field,{edge:active.field.selectionStart,up,at,from:block.start});
    }
  }
  enterMacCode=(block,up,vertical=true)=>{
    if(block?.kind!=='code'||block.end-block.start>65536||
       state.raw||state.readOnly||streamSelection.current)return false;
    const text=state.text.slice(block.start,block.end),info=layout(text,block);
    if(!info)return false;
    const field=active?.field,from=active?.block,trip=passage?.get(field);
    const back=trip&&trip.up!==up&&trip.from===block.start&&trip.edge===active.field.selectionStart&&
      trip.at>=info.body&&trip.at<=info.bodyEnd;
    const left=up?block:from,right=up?from:block;
    const joined=field&&left?.kind==='code'&&right?.kind==='code'&&left.literal&&right.literal&&
      !left.literal.suffix&&!right.literal.prefix&&left.end===right.start;
    let offset=up?info.bodyEnd:info.body;
    if(back)offset=trip.at;
    else if(joined&&vertical){
      const first=up?Math.max(info.body,text.lastIndexOf('\n',info.bodyEnd-1)+1):info.body;
      const end=up?info.bodyEnd:text.indexOf('\n',first);
      const row=text.slice(first,end<0?info.bodyEnd:end);
      const column=codeColumn(field,field.selectionStart,row,up);
      if(column!=null)offset=first+column;
    }else if(joined&&right.literal.continued){
      // The seam inside a long physical line has zero source width.
      // Advance one grapheme, just as a native Left or Right would.
      const span=graphemeAt(state.text,left.end-Number(up));
      if(span)offset=span[up?0:1]-block.start;
    }
    const pos=block.start+offset,at=field?.selectionStart;
    clear();
    draw(pos,pos,{left:up&&pos===block.end});
    if(joined&&vertical&&active?.field){
      passage=new WeakMap();
      passage.set(active.field,{edge:active.field.selectionStart,up,at,from:from.start});
    }
    if(up&&!block.literal&&active?.node?.classList.contains('mac-code-body'))language(true);
    return true;
  };
  hooks.key.unshift((event,key,mod)=>{
    if(!['arrowup','arrowdown','arrowleft','arrowright'].includes(key)||mod||event.altKey||event.shiftKey||
       state.raw||state.readOnly||pageBusy||switching||composing||event.isComposing||event.keyCode===229||
       active?.field!==event.target||!active.node.classList.contains('mac-code-body')||streamSelection.current)return false;
    const field=active.field,at=field.selectionStart;
    if(at!==field.selectionEnd)return false;
    const text=field.value,info=layout(text,active.block);
    if(!info||at<info.body||at>info.bodyEnd)return false;
    const up=key==='arrowup'||key==='arrowleft',edge=up?info.body:info.bodyEnd;
    const vertical=key==='arrowup'||key==='arrowdown';
    if(at!==edge){
      if(!vertical||text.slice(Math.min(edge,at),Math.max(edge,at)).includes('\n'))return false;
      if(!active.node.classList.contains('fence-scroll')&&!sameEditorRow(field,at,edge))return false;
    }
    event.preventDefault();
    if(active.block.literal)leave(up,vertical);
    else if(key==='arrowdown')language(false);
    else leave(up);
    return true;
  });
}
