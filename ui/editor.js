const $ = s=>document.querySelector(s);
const paper=$('#paper'), scrollPane=$('#scroll');
const state={text:'', name:'未命名.md', saved:'', raw:false, inline:false, caret:0, large:false, dense:false, readOnly:false};
let active=null, blocks=[], toastTimer, composing=false, dirty=false, paragraphView=null;
const hooks={start:[], mount:[], activate:[], key:[], update:[], status:[], changes:[], splice:[]};
// The active paragraph has its own DOM, but navigation must use the
// reader's confirmation, file-switch and return-to-link behavior.
const writingLinks=new Map();
function registerLinks(kind,attach){
  writingLinks.set(kind,attach);
  hooks.mount.push((node,block)=>{
    if(state.raw||block.kind==='export'||!block.html?.includes('data-'+kind+'='))return;
    node.querySelectorAll('a[data-'+kind+']').forEach((link,index)=>attach(link,index,block));
  });
}

function notify(message){
  const el=$('#toast');
  el.textContent=message;
  el.hidden=false;
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>el.hidden=true,2800);
}
function button(parent,label,title,handler,id){
  const el=document.createElement('button');
  el.type='button';
  if(id) el.id=id;
  el.textContent=label;
  el.title=title||label;
  el.addEventListener('mousedown',e=>e.preventDefault());
  el.onclick=handler;
  $(parent).append(el);
  return el;
}
function status(){
  dirty=state.large ? pageEdits.size>0 : state.text!==state.saved||fileInfo.endings!==fileInfo.savedEndings;
  $('#name').textContent=state.name+(dirty?' •':'');
  $('#source').setAttribute('aria-pressed',String(state.raw));
  hooks.status.forEach(fn=>fn());
}
function replaceActive(value,typing=false){
  if(state.readOnly||pageBusy)return;
  const {start,end}=active;
  if(state.text.slice(start,end)===value&&!lineEndings.reordered()) return;
  if(active.gridGap&&start===end&&value)return writeMacGridGap(active,value,typing);
  paragraphView=null;
  if(state.large||state.dense)flow.edit(start,end,value,typing);
  const next=state.text.slice(0,start)+value+state.text.slice(end);
  hooks.changes.forEach(fn=>fn(start,end,value,typing,next));
  state.text=next;
  active.end=start+value.length;
  for(const block of blocks){
    if(block===active.block)block.end=active.end;
    else if(block.start>=end) {block.start+=active.end-end; block.end+=active.end-end}
  }
  status();
}
const autoFieldSize=globalThis.CSS?.supports?.('field-sizing','content');
function resize(el){
  // A verified Mac paragraph should occupy the same rows on either side
  // of a click. A default two-row textarea shifts the entire end of a
  // bottom-anchored window. Partial lines still need explicit sizing.
  // The visible sheet already sizes a projected Mac block. Let WebKit
  // size the field too, including when a selection reveals its source.
  // Avoid a synchronous scroll read and write on every keystroke.
  const mac=desktop&&window.__rillMac===true;
  if(autoFieldSize&&el===active?.field&&!state.raw&&el.value.length<=8192&&
    (!state.large||mac&&!sourceFragment(active.block))&&
    (mac&&active.node.classList.contains('local-format')||
      active.block.kind==='paragraph'&&!active.node.matches('.heading,.embedded-source')&&
      !active.node.querySelector('.equation,.inline-math-tools'))){
    if(!el.style.fieldSizing){
      el.style.fieldSizing='content';el.style.height='';el.style.overflow='';
    }
    return;
  }
  if(el.style.fieldSizing)el.style.fieldSizing='';
  if(state.raw&&el.value.length>100000){
    el.style.height='calc(100vh - 200px)';
    el.style.overflow='auto';
    return;
  }
  el.style.overflow='';
  const top=scrollPane.scrollTop;
  el.style.height='auto';
  const min=active?.node?.classList.contains('mac-code-part')?0:32;
  el.style.height=Math.max(min,el.scrollHeight+2)+'px';
  scrollPane.scrollTop=top;
}
function selection(){
  const el=active?.field;
  return el?[el.selectionStart,el.selectionEnd]:[0,0];
}
// The browser dispatches "close" in a later task. Only the explicit
// dismissal is allowed to restore a selection. A replacement, file switch
// or another input event may already have established a new caret by then.
function editorDismissal(view,button,field,cleanup){
  const owner=fileInfo,id=documentId,source=state.text,start=active?.start;
  const range=field&&[field.selectionStart,field.selectionEnd,field.selectionDirection];
  function clear(){
    view.onclose=null;
    view.remove();
    cleanup?.();
  }
  function finish(){
    if(!view.open)return;
    view.close();
    clear();
    if(range&&field.isConnected&&field===active?.field&&start===active.start&&
       fileInfo===owner&&documentId===id&&state.text===source&&!$('dialog[open]')){
      field.focus({preventScroll:true});field.setSelectionRange(...range);
      markCaret();
    }
  }
  button.onclick=finish;
  view.oncancel=e=>{e.preventDefault();finish()};
  view.onclose=clear;
  return finish;
}
function markCaret(){
  if(active?.field) state.caret=active.start+active.field.selectionStart;
}
function showCaret(){
  if(!active?.field||(!state.large&&state.raw&&state.text.length>100000)) return;
  const el=active.field, rect=el.getBoundingClientRect();
  const box=active.showCodeCaret?.()??projectedCaretBox(el);
  if(box){
    const view=scrollPane.getBoundingClientRect();
    if(box.top<view.top+5||box.bottom>view.bottom-5)
      scrollPane.scrollTop+=box.top-view.top-view.height*.44;
    return;
  }
  if(rect.height<scrollPane.clientHeight*.75){el.scrollIntoView({block:'nearest'});return}
  const probe=document.createElement('div');
  Object.assign(probe.style,{position:'absolute',visibility:'hidden',width:rect.width+'px',
    whiteSpace:'pre-wrap',overflowWrap:'break-word',font:getComputedStyle(el).font});
  probe.textContent=el.value.slice(0,el.selectionStart)+'\u200b';
  paper.append(probe);
  const y=rect.top+probe.offsetHeight;
  probe.remove();
  const view=scrollPane.getBoundingClientRect();
  if(y<view.top+25||y>view.bottom-20)scrollPane.scrollTop+=y-view.top-view.height*.44;
}
// Locate the displayed text run under the pointer, then locate that run
// in the source. Keep ambiguous generated content (MathML, images, etc.)
// on the block editing path instead of guessing at an internal TeX offset.
function pointerOffset(e,b){
  if(b.kind==='quote'){
    const hit=macBlocks.quotePoint(e,b.node,b);
    if(hit)return b.start+hit.at;
  }
  if(b.kind==='code')return codePoint(e,b);
  if(b.kind==='math')return b.start+(equationBounds(state.text.slice(b.start,b.end))?.end??(b.end-b.start));
  const equation=state.inline&&e.target.closest('math:not([display=block])');
  if(equation)return inlineFormulaOffset(b,equation);
  const prose=['heading','paragraph','list','quote','source','context-pending'].includes(b.kind);
  if((!prose&&!e.target.closest('.mac-definition'))||e.target.closest('math,img,.image-missing'))return b.end;
  const {clientX:x,clientY:y}=e;
  const hit=document.caretPositionFromPoint?.(x,y)??document.caretRangeFromPoint?.(x,y);
  if(!hit)return b.kind==='heading'?macBlocks.last(b):b.end;
  const target=hit.offsetNode??hit.startContainer;
  const edge=macMathEdge(e,b.node,target,hit.offset??hit.startOffset);
  if(edge)return macReaderMathEdge(b,edge);
  const offset=sourceOffset(b,target,hit.offset??hit.startOffset);
  if(offset==null&&(state.inline&&b.node.querySelector('math')||desktop&&window.__rillMac===true&&
     b.node.querySelector('img[data-path],.image-missing')))return null;
  return offset??(b.kind==='heading'?macBlocks.last(b):b.end);
}
function sourceOffset(b,target,local){
  if(!target||target.nodeType!==3||!b.node.contains(target))return null;
  // These two projections use section.textContent directly. No Markdown
  // has been interpreted yet, including :aliases: and any markup syntax.
  if((b.kind==='context-pending'||b.kind==='source')&&target===b.node.firstChild){
    const pos=b.start+local;
    return /[\uDC00-\uDFFF]/.test(state.text[pos])?pos-1:pos;
  }
  const raw=state.text.slice(b.start,b.end),projection=emojiProjection(raw,b);
  const source=projection?.text??raw;
  for(const {node,from,skip=0} of sourceRuns(b,raw,projection)){
    if(node!==target)continue;
    let offset=from+Math.max(skip,local);
    if(/[\uDC00-\uDFFF]/.test(source.charAt(offset)))offset--;
    return b.start+(projection?.source(offset)??offset);
  }
  return null;
}
// A click maps from DOM to source, highlighter endpoints go the opposite
// way. Walk the exact same rendered runs in both directions.
function* sourceRuns(b,raw,projection,skipDecorations=false){
  const source=projection?.text??raw;
  const textRow=macBlocks.textRows(b,raw,projection);
  const container=b.kind==='list'||b.kind==='quote';
  const addresses=macBlocks.addresses(projection);
  const code=projection?.runs?.filter(r=>r.tag==='code');
  const mappedCode=code?.length&&code.length===b.node.querySelectorAll('code').length;
  const notes=projection?.runs?.filter(r=>r.tag==='note');
  let noteIndex=0;
  let index=0;
  let base=0,atom=0,address=0,spans;
  let walk;
  const pictures=macPictureSpans(b,raw,projection);
  if(!pictures)return;
  if(pictures.length||state.inline&&b.node.querySelector('math')){
    spans=state.inline&&b.node.querySelector('math')?inlineFormulaSpans(b,raw,projection):[];
    if(!spans)return;
    if(pictures.length)spans=spans.concat(pictures).sort((a,b)=>a.from-b.from);
    // Visit even a textless mspace as one token. Never let a neighbouring
    // text node match TeX letters, or search past the next opening delimiter.
    walk=document.createTreeWalker(b.node,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT,{
      acceptNode(node){
        if(node.parentElement?.localName==='math'||pictures.length&&node.parentElement?.classList.contains('image-missing'))
          return NodeFilter.FILTER_REJECT;
        return node.nodeType===3||node.localName==='math'||pictures.length&&node.matches('img[data-path],.image-missing')?
          NodeFilter.FILTER_ACCEPT:NodeFilter.FILTER_SKIP;
      }
    });
  }else walk=document.createTreeWalker(b.node,NodeFilter.SHOW_TEXT);
  while(walk.nextNode()){
    const node=walk.currentNode;
    if(node.nodeType!==3){
      const span=spans[atom++];
      if(node!==span?.node)return;
      base=span.to;
      yield span;
      continue;
    }
    if(skipDecorations&&(!node.length||node.parentElement.closest('button,.doc-toc,[data-repeated]')))continue;
    if(b.kind==='footnote'&&(node.parentElement.classList.contains('mac-definition')||
        node.parentElement.closest('.footnote-returns,.footnote-back')))continue;
    const row=textRow?.(node);
    if(textRow&&!row)continue;
    // A renderer newline before the first <li> or <p> has no source
    // extent. Consuming it would advance the fallback walker to the
    // second item when the list is too large or irregular for textRows.
    const layout=container&&node.data.includes('\n')&&!node.parentElement.closest('pre,code');
    if(layout&&!node.data.trim())continue;
    const skip=layout&&node.data.startsWith('\n')?1:0;
    const data=skip?node.data.slice(skip):node.data;
    // A literal ] after a footnote is distinct from its hidden closer.
    // Keep the entire label together even when it repeats earlier prose.
    if(notes?.length&&node.parentElement.matches('.footnote-ref > sup.mac-note')){
      const run=notes[noteIndex++];
      if(!run||raw.slice(run.body,run.tail)!==data)return;
      base=projection.display(run.end);
      yield {node,from:projection.display(run.body),to:projection.display(run.tail)};
      continue;
    }
    // A code span can display the same backtick as its opening marker.
    // Match complete bodies in parser order, then skip both closing
    // padding and ticks so a following space maps to the next word.
    if(mappedCode&&node.parentElement.localName==='code'){
      const run=code[index++];
      if(!run)return;
      const from=projection.display(run.body),to=projection.display(run.tail);
      if(from<base||source.slice(from,to)!==data||row&&(from<row[0]||to>row[1]))return;
      base=projection.display(run.end);
      yield {node,from:from-skip,to,skip};
      continue;
    }
    let at=source.indexOf(data,row?Math.max(base,row[0]):base);
    while(at>=0&&address<addresses?.length){
      const [tail,end]=addresses[address];
      if(at+data.length<=tail)break;
      if(at<end)at=source.indexOf(data,end);
      address++;
    }
    if(at<0||row&&at+data.trimEnd().length>row[1]||spans&&at+data.length>(spans[atom]?.from??source.length))continue;
    base=at+data.length;
    yield {node,from:at-skip,to:base,skip};
  }
}
function renderBlock(node,b){
  if(b.listPart)macLists.decorate(node,b);
  if(b.quotePart)macQuotes.decorate(node,b);
  if(b.kind!=='math'||!updateMacFormula(node,b))node.innerHTML=b.html;
  hooks.mount.forEach(fn=>fn(node,b));
}
function activate(node,b,pos=b.end,end=pos,opt={}){
  if(state.readOnly&&!state.raw)return;
  if(b.listPart)macLists.decorate(node,b);
  if(b.quotePart)macQuotes.decorate(node,b);
  active={node,block:b,start:b.start,end:b.end};
  if(opt.gridGap&&b.kind==='paragraph'&&b.start===b.end)active.gridGap=opt.gridGap;
  // A paste can finish at a delimiter. Only enter its visible body if
  // this exact block ends there. Never skip an existing suffix or let a
  // source-mode redo jump to the end of the document.
  if(opt.macEdge==='paste'){
    const endsHere=b.end===pos||b.end===pos+1&&state.text[pos]==='\n';
    const enter=endsHere&&!state.raw&&!b.literal&&
      (b.gridPart||['table','code','math','heading'].includes(b.kind));
    opt={...opt,macEdge:enter?'last':undefined};
  }
  // Document jumps enter the visible writing range. Pointer hits and
  // ordinary history selections already own exact source offsets.
  if(opt.macEdge&&pos===end&&!sourceFragment(b))
    pos=end=opt.macEdge==='last'?macBlocks.last(b):macBlocks.first(b);
  state.caret=pos;
  node.classList.add('editing');
  node.replaceChildren();
  const text=state.text.slice(b.start,b.end);
  if(opt.historyCell)opt=macGridHistory.locate(b,text,pos,opt);
  for(const hook of hooks.activate){
    if(hook(node,b,text,opt)) return;
  }
  const field=active.field=document.createElement('textarea');
  field.setAttribute('aria-label',state.raw?'Markdown 源码':'编辑段落');
  field.value=text;
  field.readOnly=state.readOnly;
  if(state.raw)field.id='raw';
  if((opt.macEdge==='last'||opt.historyCell)&&b.kind==='context-pending'){
    const owner=active;
    owner.macEnd=opt.macEdge==='last';
    if(opt.historyCell)owner.cellReplay={pos,historyCell:opt.historyCell};
    const cancel=()=>{owner.macEnd=false;owner.cellReplay=null};
    for(const event of ['input','pointerdown','keydown','blur','compositionstart'])
      field.addEventListener(event,cancel,{once:true});
  }
  field.placeholder=state.text?'':'开始写作…';
  field.spellcheck=false;
  field.autocapitalize='off';
  node.append(field);
  // Marked text belongs to the input method. It must not leak into drafts
  // or become a sequence of independently undoable spelling candidates.
  let initial,replacing;
  const inlineTyping=macInlineTyping(field);
  const span=()=>[active.start+field.selectionStart,active.start+field.selectionEnd,field.selectionDirection];
  // The compact text diff excludes identical prefixes and suffixes.
  // Preserve an actual replacement selection independently of that diff.
  field.addEventListener('beforeinput',event=>{
    replacing=null;
    // Deleting forward and backspacing can leave identical text, but
    // undo must put the caret on opposite sides of the restored glyph.
    const deletion=desktop&&window.__rillMac===true&&event.inputType?.startsWith('delete');
    if(field!==active?.field||composing||event.isComposing||event.defaultPrevented)return;
    const extend=inlineTyping?.(event);
    if((!extend&&!state.large&&!deletion&&field.selectionStart===field.selectionEnd)||
       !/^(insert|delete)/.test(event.inputType))return;
    replacing={event,before:span(),extend};
  });
  field.addEventListener('compositionstart',()=>{
    if(field!==active?.field||composing)return;
    replacing=null;composing=true;initial=span();
  });
  field.addEventListener('compositionend',event=>{
    if(field!==active?.field)return;
    composing=false;
    if(active.draftStyle&&macStyle.commit(field)){initial=null;return}
    if(initial&&event.data?.endsWith(']')&&macAlerts.complete(field,initial)){initial=null;return}
    if(initial)editCommands.record(initial,span(),()=>syncField(false,initial));
    else syncField(false);
    initial=null;
  });
  field.oninput=event=>{
    if(field!==active?.field)return;
    const prior=replacing;replacing=null;
    if(composing){resize(field);return}
    if(active.draftStyle&&macStyle.commit(field))return;
    // WebKit/Chromium may emit many input events for the same bulk change.
    // Keep the current caret but don't repeat layout, TeX and outline work.
    const {start,end}=active;
    if(field.value===state.text.slice(start,end)){markCaret();return}
    if(!event.isComposing&&!bulkTextEvents.has(event)&&
       (event.inputType==='insertText'&&event.data?.endsWith(']')||
        event.inputType==='insertFromPaste'&&end-start>=2)&&macAlerts.complete(field,prior?.before))return;
    if(prior&&!prior.event.defaultPrevented&&event.inputType===prior.event.inputType){
      // A diff cannot tell which identical character was deleted or whether
      // Backspace or Delete put the caret there. Preserve both positions.
      const typing=!bulkTextEvents.has(event)&&(prior.extend?.()||prior.before[0]===prior.before[1]);
      editCommands.record(prior.before,span(),()=>syncField(typing,prior.before));
    }else syncField(!bulkTextEvents.has(event));
  };
  field.onselect=field.onkeyup=field.onclick=markCaret;
  field.focus({preventScroll:true});
  field.setSelectionRange(pos-b.start,end-b.start);
  styleField();
  if(!opt.still)showCaret();
}
// A page boundary can make a literal example look like a complete
// Markdown block. Only the enclosing document decides its meaning.
function sourceFragment(block){
  return block?.kind==='context-pending'||!!block?.literal||!!block?.gridPart;
}
// Before the prefix arrives a list marker may be a literal code example.
// Record just the requested newline. Reflow must never edit it later.
function literalReturn(block){
  return block.kind==='code'||block.kind==='metadata'||
    desktop&&window.__rillMac===true&&block.kind==='context-pending';
}
function styleField(){
  const field=active.field;
  const match=/^(#{1,6}) /.exec(field.value);
  field.className=state.raw||sourceFragment(active.block)?'':(match?'h'+match[1].length:
    macBlocks.titleLayout(field.value,active.block)?.tag??'');
  active.node.classList.toggle('heading',!!field.className);
  if(!composing&&!state.raw)hooks.update.forEach(fn=>fn(field));
  resize(field);
}
function syncField(typing,before){
  if(state.readOnly)return;
  const field=active.field,range=active.block.macRange;
  let value=field.value,joined=false;
  if(range&&before&&!composing&&field.selectionStart===field.selectionEnd){
    const pos=field.selectionStart;
    const corrected=macRanges.joinedQuote(range,before[0]-active.start,before[1]-active.start,value,pos);
    if(corrected!=null){
      field.setRangeText(corrected.slice(pos),pos,value.length,'start');
      value=corrected;joined=true;
    }
  }
  macBlocks.typedMarkers(value,typing);
  const shrinking=state.dense&&value.length<active.end-active.start;
  if(joined)lineEndings.join(()=>replaceActive(value,false));
  else replaceActive(value,typing);
  markCaret();
  if(macRanges.restore(field))return;
  styleField();
  if(active.showCodeCaret&&active.node.classList.contains('fence-scroll')&&field.scrollWidth>field.clientWidth)
    active.showCodeCaret();
  // A wrapped paragraph can straddle the viewport's top after a resize.
  // If an edit collapses it, WebKit may leave the entire field above us.
  if(shrinking&&!paper.classList.contains('typewriter-mode'))requestAnimationFrame(()=>{
    if(field!==active?.field||field!==document.activeElement||composing)return;
    const rect=field.getBoundingClientRect(),pane=scrollPane.getBoundingClientRect();
    if(rect.bottom<=pane.top||rect.top>=pane.bottom)showCaret();
  });
}
// replaceActive already shifts the following source ranges. Reuse them only
// for a single, blank-line-delimited prose change in a fully mounted view.
// Definitions, raw HTML, edits to math and structural changes need full context.
// Querying this from the outline must leave both the live editor and its
// original undo snapshot untouched.
function currentProseHTML(){
  if(!active?.paragraph||active.paragraph.view.blocks!==blocks||composing||state.raw||state.large||state.dense)return;
  const {paragraph,block,start,end,field}=active;
  const {view}=paragraph,previous=view.text,text=state.text;
  const mac=desktop&&window.__rillMac===true;
  const structured=mac&&['heading','list','quote'].includes(block.kind);
  if(state.readOnly||pageBusy||switching||block.kind!==paragraph.kind||
     (!structured&&block.kind!=='paragraph')||start!==paragraph.start||
     block.start!==start||block.end!==end||text.length>180000||
     (previous.length<=20000&&text.length>20000)||
     text.length-end!==previous.length-paragraph.end||
     field?.value!==text.slice(start,end)||
     !text.startsWith(previous.slice(0,start))||!text.endsWith(previous.slice(paragraph.end)))return;
  if(text===previous)return block.html;
  const before=previous.slice(start,paragraph.end),value=field.value;
  const independent=line=>line.length>0&&line.length<=8192&&line.trim()===line&&!/[\n\r\[\\<$]/.test(line);
  if(structured){
    if(!macBlocks.stableRows(block,before,value,independent))return;
  }else if(!independent(before)||!independent(value))return;
  if(start&&!text.startsWith('\n\n',start-2))return;
  if(end<text.length&&!text.startsWith('\n\n',end)&&text.slice(end)!=='\n')return;
  // On Mac, untouched formulas, tables and code own their local source.
  // replaceActive already moved each containing block by the UTF-16 delta.
  // Never render a changed block with TeX in isolation, even when the
  // expression is on an unchanged row of the same list or quotation.
  if(mac&&structured&&(/[\\$]/.test(before)||/[\\$]/.test(value)))return;
  view.prose??=!/<|!\[|\[\^/.test(previous)&&(mac||!/[\\$]/.test(previous))&&
    blocks.every(b=>b.kind==='paragraph'||b.kind==='heading'||
      mac&&['list','quote','rule','math','table','code'].includes(b.kind));
  if(!view.prose)return;
  const fresh=call({op:'render',text:value,inline:state.inline,tags:equationTags});
  if(fresh.length===1&&fresh[0].kind===block.kind&&fresh[0].start===0&&fresh[0].end===value.length)return fresh[0].html;
}
function restoreParagraph(){
  if(!active?.paragraph||active.paragraph.view.blocks!==blocks||
    composing||state.raw||state.large||state.dense||!active.node.isConnected||
    active.field?.value!==state.text.slice(active.start,active.end))return false;
  const {node,block,paragraph}=active;
  if(paragraph.view!==paragraphView||paragraphView.text!==state.text){
    const html=currentProseHTML();
    if(html==null)return false;
    if(paragraph.view.text!==state.text){
      block.html=html;
      renderBlock(paragraph.section,block);
      if(block.kind==='heading')projectContents.commitHeading(block);
      paragraph.view.text=state.text;
    }
    paragraphView=paragraph.view;
  }
  active=null;block.node=paragraph.section;
  node.replaceWith(paragraph.section);
  return true;
}
// A Mac heading, list or quotation already has a complete source range
// and uses the normal textarea. Reuse only a verified plain text layout.
// Interactive embeds, partial source and unrecognized markers keep their
// own mounting paths. Structural edits still need the document renderer.
function reusableTextBlock(block,section){
  if(section.parentNode!==paper||section.childElementCount!==1)return false;
  const element=section.firstElementChild;
  if(block.kind==='paragraph')
    return element.tagName==='P'&&!section.querySelector('a,button,input,math,svg,img,video,audio,.image-missing,.doc-toc');
  if(!desktop||window.__rillMac!==true||sourceFragment(block)||
     !['heading','list','quote'].includes(block.kind)||block.end-block.start>8192||
     section.querySelector('a,button,input:not([type=checkbox]),math,svg:not(.markdown-alert-title > svg),img,video,audio,.image-missing,.doc-toc,pre,table'))return false;
  const plan=macBlocks.describe(state.text.slice(block.start,block.end),block);
  return plan&&element.localName===plan.tag;
}
function focusParagraph(block,pos,still){
  const view=paragraphView??active?.paragraph?.view;
  if(view?.blocks!==blocks||(!active&&view.text!==state.text)||
     state.raw||state.large||state.dense||state.readOnly||composing||switching||pageBusy)return false;
  const section=block.node;
  if(!reusableTextBlock(block,section))return false;
  // Switching away from a taller field above the target must not move the
  // clicked paragraph. Keyboard navigation still follows the caret.
  // Focusing the temporary textarea can also collapse a tall final block
  // for one layout pass. WebKit then clamps the scroll offset to its end.
  const y=still&&(active&&active.start<block.start||block.kind==='quote'||block.kind==='list')?
    section.getBoundingClientRect().top:null;
  if(active&&!restoreParagraph())return false;
  const editor=document.createElement('section');
  editor.className='block '+block.kind;
  section.replaceWith(editor);block.node=editor;
  activate(editor,block,pos,pos,{still});
  active.paragraph={section,view:paragraphView,kind:block.kind,start:block.start,end:block.end};
  if(y!==null)scrollPane.scrollTop+=editor.getBoundingClientRect().top-y;
  return true;
}
// Only the current editor owns this snapshot. History never retains the
// DOM or a document copy. Reuse it only on an exact whole-source return.
function undoParagraph(previous,at,removed,inserted,span){
  if(!active?.paragraph||state.large||state.dense||state.raw||state.readOnly||
     switching||pageBusy||composing)return false;
  const {field,block,paragraph,start,end}=active;
  const i=blocks.indexOf(block),delta=inserted-removed;
  const a=span?.start??at+inserted,b=span?.end??a;
  if(i<0||block.kind!==paragraph.kind||paragraph.view.blocks!==blocks||paragraph.view.text!==state.text||
     !field?.isConnected||field.value!==previous.slice(start,end)||
     block.start!==start||block.end!==end||paragraph.start!==start||paragraph.end!==end+delta||
     at<start||at+removed>end||a<start||b>paragraph.end||a>b)return false;
  for(let j=i+1;j<blocks.length;j++){
    blocks[j].start+=delta;blocks[j].end+=delta;
  }
  active.end=block.end=paragraph.end;
  paragraphView=paragraph.view;
  field.value=state.text.slice(start,paragraph.end);
  field.focus({preventScroll:true});
  field.setSelectionRange(a-start,b-start,span?.direction??'none');
  markCaret();styleField();showCaret();
  return true;
}
function draw(pos=null,end=pos,opt={}){
  paragraphView=null;
  if(state.large){flow.draw(pos,end,opt);return}
  if(state.dense&&(state.raw||state.text.length<12000)){
    flow.reset();state.dense=false;
  }
  if(state.dense&&!state.raw){flow.draw(pos,end,opt);return}
  active=null; composing=false;
  const oldTop=scrollPane.scrollTop;
  if(state.raw){
    const node=document.createElement('div');
    paper.replaceChildren(node);
    blocks=[];
    activate(node,{start:0,end:state.text.length,kind:'source'},pos??state.caret,end??pos??state.caret,opt);
    return;
  }
  // Do not build thousands of disposable HTML strings only to fall back to source.
  let breaks=0, i=-1;
  if(state.text.length>20000){
    while((i=state.text.indexOf('\n\n',i+1))>=0&&breaks<=2500)breaks++;
  }
  const parsed=breaks>2500||state.text.length>180000?null:renderDocument();
  if(!parsed||parsed.length>2500){
    state.dense=true;
    return flow.draw(pos,end,opt);
  }
  blocks=macBlocks.paragraphs(parsed,opt.keepRange?{pos,end}:null);
  paragraphView={text:state.text,blocks};
  let target=null;
  if(!state.readOnly&&(pos!==null||!blocks.length)){
    pos??=0;end??=pos;
    if(pos===end)macQuotes.openGap(blocks,pos);
    else if(opt.keepRange){
      macQuotes.combine(blocks,pos,end);
      macRanges.combine(blocks,pos,end);
    }
    target=blocks.find(b=>pos>=b.start&&pos<=b.end);
    target??=macFinalGrid(blocks,pos,opt.macEdge);
    if(opt.gridGap&&target?.kind==='table'&&pos===(opt.gridGap.leading?target.start:target.end))target=null;
    if(opt.keepRange&&end>pos&&(!target||end>target.end||target.kind==='table')){
      // A source selection can cross paragraphs. Keep every selected byte
      // editable as a single region until the user leaves the source range.
      const touched=blocks.filter(b=>b.end>pos&&b.start<end);
      target={start:Math.min(pos,touched[0]?.start??pos),end:Math.max(end,touched.at(-1)?.end??end),
        kind:'paragraph',html:''};
      blocks=blocks.filter(b=>b.end<=pos||b.start>=end).concat(target).sort((a,b)=>a.start-b.start);
    }
    if(!target){
      target={start:pos,end:pos,kind:'paragraph',html:''};
      const i=blocks.findIndex(b=>b.start>pos||opt.gridGap?.leading&&b.start===pos);
      blocks.splice(i<0?blocks.length:i,0,target);
    }
  }
  // A structural edit can require a complete reparse. Give the next
  // plain text block a reader snapshot too, so one such edit does not
  // force a full redraw on every subsequent click.
  const resume=target&&desktop&&window.__rillMac===true&&pos===end&&!opt.macEdge&&!opt.keepRange&&
    !sourceFragment(target)&&['paragraph','heading','list','quote'].includes(target.kind)&&
    target.html&&target.end-target.start<=8192&&!projectContents.isMarker(state.text,target)&&
    !/<(?:a|button|input|math|svg|img|video|audio|pre|table)\b|image-missing/.test(target.html);
  const view=document.createDocumentFragment();
  for(const b of blocks){
    const node=b.node=document.createElement('section');
    node.className='block '+b.kind;
    if(b!==target||resume)renderBlock(node,b);
    node.onclick=e=>{
      if(state.readOnly||composing||switching||pageBusy||!node.isConnected||
         active?.node===node||!getSelection().isCollapsed||e.defaultPrevented)return;
      const cell=e.target.closest('td,th');
      if(!cell&&pickMacInline(e,b))return;
      const pos=pointerOffset(e,b);
      if(pos==null)return notify('无法确认原文位置，请在源码模式中编辑');
      if(!cell&&focusParagraph(b,pos,true))return;
      draw(pos,pos,cell?gridPointerOptions(e,b,cell):{still:true});
    };
    view.append(node);
  }
  paper.replaceChildren(view);
  scrollPane.scrollTop=oldTop;
  if(resume&&focusParagraph(target,pos,opt.still))return;
  if(target)activate(target.node,target,pos,Math.min(end,target.end),opt);
  // A block with links or equations skips the reusable reader snapshot.
  // Its full height is known only after activation.
  if(opt.still&&desktop&&window.__rillMac===true&&(target?.kind==='quote'||target?.kind==='list'))
    scrollPane.scrollTop=oldTop;
}
function finish(advance){
  if(state.readOnly||!active||state.raw)return;
  const pos=active.end;
  if(!advance){
    state.caret=pos;
    if(!restoreParagraph())draw();
    // Removing the selected textarea in WebKit may leave the document
    // selection collapsed without delivering a selectionchange event.
    documentStats.leaveEditor();
    return;
  }
  const tail=state.text.slice(pos);
  if(!tail.startsWith('\n\n')){
    replaceActive(state.text.slice(active.start,pos)+(tail.startsWith('\n')?'\n':'\n\n'));
  }
  draw(pos+2);
}
function toggleSource(){
  if(pageBusy||state.readOnly||composing||switching||streamInput.hold())return;
  markCaret();
  const top=scrollPane.scrollTop,field=active?.field;
  const span=state.large&&streamSelection.current;
  if(span?.preview)return;
  const y=sourceAnchor.capture(field);
  const direction=field?.selectionDirection;
  const start=Math.min(state.text.length,state.caret);
  const end=field?Math.min(state.text.length,active.start+field.selectionEnd):start;
  state.raw=!state.raw;
  status();
  if(span){
    draw();
    if(span.store===flow.store)streamSelection.select(span.anchor,span.focus,undefined,undefined,span.data);
    return;
  }
  draw(start,end,{keepRange:end>start,imageSource:end>start});
  editCommands.orient(direction);
  if(!active)scrollPane.scrollTop=top;
  else sourceAnchor.restore(y);
}
function updateSelection(q,redraw=false){
  if(state.readOnly||!active?.field)return;
  const field=active.field;
  const [start,end]=selection();
  const request={text:field.value,start,end,...q};
  if(q.op==='edit'&&q.action==='heading'){
    const plan=macBlocks.titleLayout(field.value,active.block);
    if(plan?.suffix){
      if(start<plan.rows[0].body||end>plan.rows[0].end)return;
      request.action='writing-heading';
    }
  }
  const value=call(request);
  const base=active.start;
  if(q.op==='edit'&&q.action==='heading')active.draftHeading=false;
  // Repeated quote markers can make a minimal text diff start on the
  // following row. Preserve the actual key position for Undo and Redo.
  const keepSelection=desktop&&window.__rillMac===true&&(q.op==='macQuoteEnter'||q.op==='edit'&&
    (Object.hasOwn(paragraphKinds,q.action)||['heading','nest','unnest','code','strike','bold','italic','underline','mark','link'].includes(q.action)));
  const direction=keepSelection?field.selectionDirection:'none';
  if(keepSelection){
    editCommands.record([base+start,base+end,direction],[base+value.start,base+value.end,direction],
      ()=>replaceActive(value.text));
  }else replaceActive(value.text);
  if(redraw)draw(base+value.start,base+value.end);
  else{
    field.value=value.text;
    field.focus();
    field.setSelectionRange(value.start,value.end,direction);
    styleField();markCaret();showCaret();
  }
}
function format(action,value=''){
  if(pageBusy||state.readOnly||streamSelection.handleCommand(action))return;
  if(macGridFormat.handle(action))return;
  if(!active)draw(state.caret);
  if(!active?.field){notify('请先选择要编辑的文字');return}
  if(desktop&&window.__rillMac===true&&!state.raw&&action==='link'){
    if(active.block.literal||active.inlineEquation||!['paragraph','list','quote','heading'].includes(active.block.kind))return;
    try{return updateSelection({op:'edit',action,value:'mac',references:inlineReferences(active.field.value)})}
    catch(error){return notify(error.message)}
  }
  if(macStyle.start(action))return;
  if(desktop&&window.__rillMac===true&&action==='code'){
    if(!state.raw&&['code','math','metadata'].includes(active.block.kind))return;
    try{return updateSelection({op:'edit',action,value:'mac'})}
    catch(error){return notify(error.message)}
  }
  updateSelection({op:'edit',action,value});
}
function editorKeys(e){
  if(composing||shortcutTextInput(e)||e.defaultPrevented||e.target.closest?.('dialog'))return;
  const mod=e.metaKey||e.ctrlKey;
  const key=shortcutEditor.editorKey(e);
  if(mod&&!e.altKey&&!e.shiftKey&&key==='/'){e.preventDefault();toggleSource();return}
  if(hooks.key.some(fn=>fn(e,key,mod))||state.readOnly)return;
  const f=active?.field;
  if(!f||e.target!==f)return;
  if(mod&&!e.altKey&&!e.shiftKey&&['b','i','k'].includes(key)){
    e.preventDefault();format({b:'bold',i:'italic',k:'link'}[key]);return;
  }
  const [a,b]=selection();
  if(key==='tab'){e.preventDefault();format('insert',macInlineTab.literal());return}
  if(!mod&&!e.shiftKey&&!e.altKey&&flowBoundary(key,f)){e.preventDefault();return}
  if(state.raw)return;
  if(key==='escape'){e.preventDefault();finish(false);return}
  if(key==='enter'){
    e.preventDefault();
    if(mod)finish(true);
    else if(!e.shiftKey&&a===3&&b===a&&active.start===0&&f.value==='---'&&
        (!state.large||flow.store.pieces[0].page===0)){
      // An empty first YAML line parses as two horizontal rules. Keep the
      // current textarea intact until the writer has entered the first key.
      updateSelection({op:'edit',action:'frontmatter'});
      active.block.kind='metadata';
    }
    else if(e.shiftKey||literalReturn(active.block))format('insert','\n');
    else updateSelection({op:'enter'},true);
    return;
  }
  // Option-arrows and Option-Backspace belong to native word navigation
  // and deletion. A virtual field may have no mounted neighbour at all.
  if(a!==b||mod||e.shiftKey||e.altKey)return;
  const prev=(key==='arrowup'||key==='arrowleft')&&a===0;
  const next=(key==='arrowdown'||key==='arrowright')&&
    (b===f.value.length||active.block.kind==='heading'&&active.start+b===macBlocks.last(active.block));
  if(prev||next){
    const neighbor=blocks[blocks.indexOf(active.block)+(prev?-1:1)];
    if(neighbor){
      e.preventDefault();
      const pos=prev?macBlocks.last(neighbor):macBlocks.first(neighbor);
      if(!macRule.pick(neighbor)&&!focusParagraph(neighbor,pos,false))draw(pos);
    }
  }
  if(key==='backspace'&&a===0&&active.start>0){
    const i=active.start, prev=blocks[blocks.indexOf(active.block)-1];
    const from=prev?.end??0;
    e.preventDefault();
    if(from<i){active.start=from;replaceActive(f.value);draw(from)}
  }
}
function start(){
  $('#source').onclick=toggleSource;
  paper.onclick=e=>{
    if(state.readOnly||composing||switching||pageBusy||state.raw||state.large||
       e.target!==paper||!getSelection().isCollapsed)return;
    if(active&&active.field&&!active.field.value)return;
    if(active)finish(false);
    else draw(state.text.length);
  };
  document.addEventListener('keydown',editorKeys);
  window.addEventListener('resize',()=>{if(active?.field)resize(active.field)});
  button('#tools','B','粗体 (⌘B)',()=>format('bold')).style.fontWeight='bold';
  button('#tools','I','斜体 (⌘I)',()=>format('italic')).style.fontStyle='italic';
  button('#tools','链接','插入链接 (⌘K)',()=>format('link'));
  button('#tools','代码','行内代码',()=>format('code'));
  status();markStartup?.('status');
  draw(0);markStartup?.('draw');
  hooks.start.forEach(fn=>fn());
}

// Block tools place a new block after the current one. Source mode inserts at the selection.
function insertBlock(text,offset){
  if(pageBusy||switching||composing||state.readOnly||streamSelection.rejectCommand())return;
  if(state.raw){format('insert','\n\n'+text+'\n\n');return}
  const at=blockInsertionPoint(state.large?state.caret:state.text.length);
  if(at==null)return;
  const pad=at===0||state.text.slice(0,at).endsWith('\n\n')?'':'\n\n';
  const tail=state.text.slice(at);
  const suffix=tail&&!tail.startsWith('\n\n')?'\n\n':'';
  const pos=at+pad.length+offset;
  const write=()=>replaceRange(at,at,pad+text+suffix);
  if(desktop&&window.__rillMac===true&&active?.field){
    const [start,end]=selection().map(i=>active.start+i);
    editCommands.record([start,end,active.field.selectionDirection],[pos,pos,'none'],write);
  }else write();
  draw(pos);
}

function replaceRange(start,end,value){
  if(state.readOnly)return;
  active={start,end};
  replaceActive(value);
  state.caret=start+value.length;
}
