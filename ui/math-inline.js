// Inline source positions come from Markdown events. The temporary ranges
// exist only in this detached rendering, never in saved or exported HTML.
function canLocateInline(kind,text,reading=false){
  return state.inline&&!state.raw&&(reading||!state.readOnly)&&(['paragraph','heading','quote','list','table'].includes(kind)||
    desktop&&window.__rillMac===true&&kind==='footnote')
    &&text.length<=32000&&(text.includes('$')||text.includes('\\('))&&!equationBounds(text);
}
function rebaseMathRows(prior,source,size){
  const old=prior?.source;
  if(!old||!source||source.fragment!==old.fragment||!prior.rows.length||prior.rows.length>256||
     !prior.rows.every(r=>r.html&&!r.issue&&!r.commandStart))return;
  // A disk batch shares one ordered TeX context. The active run is
  // reparsed by Rust. All other sources must match in the same slots.
  if(source.batch||old.batch){
    if(!source.batch||!old.batch||old.slot!==source.slot||
       source.batch.length!==old.batch.length||
       source.batch.some((text,i)=>i!==source.slot&&text!==old.batch[i]))return;
  }
  const positions=call({op:'rebaseInline',value:old.text,text:source.text,
    syntax:source.fragment?{...syntaxFeatures,fragment:true}:syntaxFeatures,
    inlineBodies:prior.rows.map(({start,end})=>[start+old.base,end+old.base])});
  const {base}=source;
  if(!positions||positions.some(([start,end])=>start<base||end>base+size))return;
  return positions.map(([start,end],i)=>({...prior.rows[i],start:start-base,end:end-base}));
}
function batchMathSource(input,run,base){
  if(input.before.length||input.after.length||input.references||earlierMacMath()||
     mathWindow.local?.needed||mathWindow.missing)return;
  const slot=input.subset.indexOf(run),batch=input.runs;
  if(slot<0||batch[slot].length>8192||batch.some(usesMathContext))return;
  return {text:batch[slot],fragment:true,base,batch,slot};
}
function locatedMath(span,text,prior){
  let run,input,base=0,context={};
  if(state.large||state.dense){
    run=flow.ownsRanges(mathWindow)&&state.text.startsWith(text,span.start)&&
      mathWindow.runs.find(r=>r.start<=span.start&&r.end>=span.start+text.length);
    if(run&&text.includes('\\')){
      const {runs,store,meta}=mathWindow;
      if(prepareMathRun(run,runs,store,meta)){
        input=mathGroupInput(mathWindow,run);
        base=span.start-run.start;
      }
    }
  }else if(text.includes('\\')&&usesMathContext(state.text)){
    context=mathContext(span);
  }
  let source,group;
  if(input)source=batchMathSource(input,run,base);
  else if(!context.before&&!context.after&&text.length<=8192)source={text,fragment:false,base};
  const rows=rebaseMathRows(prior,source,text.length);
  if(rows){
    // Neighboring blocks use local offsets. A line wrap can bring one
    // into view on the very next frame. Restore only verified neighbors,
    // never the old reading HTML of the paragraph being edited.
    if(input&&prior.source.neighbors){
      source.neighbors=prior.source.neighbors;
      mathWindow.groups??=new Map();
      input.subset.forEach((other,i)=>{
        const blocks=source.neighbors[i];
        if(blocks&&!mathWindow.groups.has(other))mathWindow.groups.set(other,blocks);
      });
    }
    return {rows,source};
  }
  if(input){
    const {runs,store,meta}=mathWindow;
    renderMathRun(run,runs,store,meta);
    group=renderMathGroups(mathWindow,run,true,input);
    if(source&&input.subset.length>1&&!mathWindow.missing)
      source.neighbors=input.subset.map(other=>other===run?null:mathWindow.groups?.get(other));
  }else{
    [group]=call({op:'mathRuns',inline:state.inline,tags:equationTags,math:{runs:[text],locate:true,...context}});
  }
  return {group,base,source};
}
function inlineRanges(span,text){
  return readInlineRanges(text,locatedMath(span,text));
}
function readInlineRanges(text,{group,base}){
  const view=document.createElement('template');
  view.innerHTML=group.map(row=>row.html).join('');
  const entries=[];
  for(const item of view.content.querySelectorAll('span[data-tex]')){
    const [start,end]=item.dataset.tex.split(' ').map(x=>Number(x)-base);
    if(start>=0&&end<=text.length&&end>=start)entries.push({
      start,end,html:item.querySelector('math')?.outerHTML,issue:texIssue(item)
    });
  }
  return entries;
}
// MathML is an indivisible source token. A radical's degree can follow its
// base in the DOM, and a Greek glyph may occur only in later prose. Verify
// the entire ordered projection before accepting any edit or selection.
function inlineFormulaSpans(block,text,projection){
  if(!canLocateInline(block.kind??'paragraph',text,true))return null;
  const rendered=block.node.querySelectorAll('math');
  let rows;
  try{rows=(projection?.math??inlineRanges(block,text)).filter(row=>row.html)}catch{return null}
  if(rows.length!==rendered.length)return null;
  const spans=[];
  let previous=0;
  for(const [i,{start,end,html}] of rows.entries()){
    if(!Number.isInteger(start)||!Number.isInteger(end)||start>=end||rendered[i].outerHTML!==html)return null;
    const size=text[start-1]==='$'&&text[end]==='$'?1:
      text.slice(start-2,start)==='\\('&&text.slice(end,end+2)==='\\)'?2:0;
    const open=start-size,close=end+size;
    if(!size||open<previous||close>text.length)return null;
    previous=close;
    spans.push({node:rendered[i],end,body:projection?.display(start)??start,
      from:projection?.display(open)??open,to:projection?.display(close)??close});
  }
  return spans;
}
// In the whitespace beside a line ending in a formula WebKit returns
// the scroll container and child index, not a text node. Use the actual
// occupied row. Never map the interior of the scroll box this way.
function macMathEdge(e,root,target,offset){
  if(!desktop||window.__rillMac!==true||!target?.matches?.('.mac-math-strip')||
      !root.contains(target)||target.childNodes.length!==1||offset!==0&&offset!==1)return;
  const rect=target.getBoundingClientRect();
  if(e.clientY<rect.top||e.clientY>rect.bottom||e.clientX>=rect.left&&e.clientX<=rect.right)return;
  const phrase=target.firstElementChild;
  const math=phrase?.querySelector('math');
  if(!math||phrase.querySelectorAll('math').length!==1)return;
  const after=offset===1;
  let punctuation='';
  for(let child=after?phrase.lastChild:phrase.firstChild;child&&!child.contains(math);
      child=after?child.previousSibling:child.nextSibling){
    if(child.nodeType!==3&&!child.matches?.('.inline-caret,.mac-text-selection'))return;
    punctuation=after?child.textContent+punctuation:punctuation+child.textContent;
  }
  return {math,after,punctuation};
}
// A phrase can be wrapped in **...** or a link. The punctuation can
// sit on either side of its hidden closer. Cross only confirmed markers.
function macMathEdgeOffset(edge,source,run,runs){
  if(!run)return;
  const {after,punctuation}=edge;
  let at=after?run.end:run.start,pending=punctuation;
  function consume(){
    if(!pending)return;
    const pos=after?at:at-pending.length;
    if(pos<0||!source.startsWith(pending,pos))return;
    at=after?pos+pending.length:pos;
    pending='';
  }
  consume();
  for(let i=(runs?.length??0)-1;i>=0;i--){
    const outer=runs[i];
    if(outer.start>=run.start||outer.end<=run.end)continue;
    if(at!==(after?outer.tail:outer.body))break;
    at=after?outer.end:outer.start;
    consume();
  }
  if(!pending)return at;
}
function macReaderMathEdge(block,edge){
  const source=state.text.slice(block.start,block.end);
  const map=macBlocks.readerMap(block,source,true);
  const spans=inlineFormulaSpans(block,source,map&&{math:map.math,display:i=>i});
  const span=spans?.find(s=>s.node===edge.math);
  if(!span)return null;
  const offset=macMathEdgeOffset(edge,source,{start:span.from,end:span.to},map?.runs);
  return offset==null?null:block.start+offset;
}
// WebKit may retarget a click to the scroll strip as a pan ends. Only
// accept that hit inside the actual equation, never on adjacent punctuation.
function hitMacInline(target,x,y){
  if(!target)return;
  const direct=target.closest('math:not([display=block])');
  if(direct)return direct;
  if(!target.matches('.mac-math-strip,.mac-math-phrase,.inline-typeset-math'))return;
  const math=target.querySelector('math');
  const r=math?.getBoundingClientRect();
  if(r&&x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom)return math;
}
// A direct Mac click selects the source body. Keep directional navigation,
// drops, context menus, table cells and modified clicks on their own paths.
function pickMacInline(e,block){
  if(!desktop||window.__rillMac!==true||!state.inline||state.raw||state.readOnly||
     block.kind==='table'||e.button||e.shiftKey||e.altKey||e.ctrlKey||e.metaKey)return false;
  const math=hitMacInline(e.target,e.clientX,e.clientY);
  if(!math)return false;
  const row=inlineFormulaSpans(block,state.text.slice(block.start,block.end))?.find(r=>r.node===math);
  if(row)draw(block.start+row.body,block.start+row.end,{still:true});
  else notify('无法确认公式位置，请在源码模式中编辑');
  return true;
}
function inlineFormulaOffset(block,equation){
  const spans=inlineFormulaSpans(block,state.text.slice(block.start,block.end));
  const hit=spans?.find(item=>item.node===equation);
  return hit?block.start+hit.end:null;
}
// While a group is being typed, an unmatched { can hide the closing dollar
// from the Markdown parser. Keep only a previously confirmed dollar pair,
// provided both delimiters and the surrounding text are unchanged. Never
// promote an arbitrary price, code span or raw dollar to editable math.
function unfinishedInlineGroup(cache,row,value){
  if(!row||!cache?.rows.includes(row)||cache.value[row.start-1]!=='$'||cache.value[row.end]!=='$')return;
  const prefix=cache.value.slice(0,row.start),suffix=cache.value.slice(row.end);
  if(!value.startsWith(prefix)||!value.endsWith(suffix))return;
  const start=row.start,end=value.length-suffix.length;
  const tex=value.slice(start,end);
  if(end<=start||/\n[ \t]*\n/.test(tex))return;
  let depth=0;
  for(const [token] of tex.matchAll(/\\.|%[^\n]*|[{}$\x60]/gu)){
    if(token==='$'||token==='\x60')return;
    if(token==='{')depth++;
    if(token==='}'&&--depth<0)return;
  }
  if(depth)return {start,end,issue:{tex,start:tex.length,end:tex.length,reason:'花括号尚未闭合'}};
}
// Clearing a formula or typing the first slash can hide its closer
// from the parser. Keep only the verified active pair while the caret
// remains immediately before that closer. Never infer one on open.
function pendingInlineEdit(cache,row,field){
  if(!desktop||window.__rillMac!==true||!row||!cache?.rows.includes(row)||
     cache.legacy!==syntaxFeatures.legacy||field.selectionStart!==field.selectionEnd)return;
  const {start,end}=row,old=cache.value,value=field.value,at=field.selectionStart;
  if(at<start||at!==end+value.length-old.length||
     value.slice(at)!==old.slice(end))return;
  if(!(old[start-1]==='$'&&old[end]==='$')&&
     !(old.slice(start-2,start)==='\\('&&old.slice(end,end+2)==='\\)'))return;
  // A click selects the TeX body. Typing a slash can replace that
  // selection (or a suffix) as well as append to the old expression.
  // All characters before the slash and both outer slices must agree.
  if(at===start){
    if(start===end||value.slice(0,start)!==old.slice(0,start))return;
  }else{
    if(value[at-1]!=='\\')return;
    const inserted=at-1<=end&&value.slice(0,at-1)===old.slice(0,at-1);
    const erased=at<end&&value.slice(0,at)===old.slice(0,at)&&/^[a-zA-Z]+$/.test(old.slice(at,end));
    if(!inserted&&!erased)return;
    let from=at;
    while(from>start&&value[from-1]==='\\')from--;
    if((at-from)%2===0)return;
  }
  const delta=at-end;
  return cache.rows.map(r=>r===row?{start,end:at,commandStart:true}:
    r.start>=end?{...r,start:r.start+delta,end:r.end+delta}:r);
}
function activeInlineRanges(field,refresh=false){
  const value=field.value,legacy=syntaxFeatures.legacy;
  const key=JSON.stringify([state.inline,equationTags,syntaxFeatures]);
  const prior=active.inlineCache?.key===key?active.inlineCache:null;
  if(refresh||prior?.value!==value){
    const was=active.inlineEquation;
    let rows=refresh?null:pendingInlineEdit(prior,was,field),source;
    if(!rows){
      const reuse=desktop&&window.__rillMac===true&&state.inline&&!state.raw&&
        !state.readOnly&&!composing&&field===active.field;
      const located=locatedMath(active,value,reuse&&!refresh?prior:null);
      rows=located.rows??readInlineRanges(value,located);
      if(reuse)source=located.source;
    }
    if(was&&!rows.some(row=>row.start===was.start)){
      const pending=unfinishedInlineGroup(prior,was,value);
      if(pending){
        source=null;
        rows.push(pending);
        // The unfinished expression can precede other intact formulas.
        // Rust validates these ranges in document order.
        rows.sort((a,b)=>a.start-b.start);
      }
    }
    active.inlineCache={value,key,legacy,rows,source};
  }
  return active.inlineCache.rows;
}
function currentInlineFormula(field){
  if(field.selectionEnd===field.value.length||!canLocateInline(active.block.kind,field.value))return;
  return activeInlineRanges(field).find(row=>field.selectionStart>=row.start&&field.selectionEnd<=row.end);
}
function refreshInlinePreview(field){
  const row=active.inlineEquation=currentInlineFormula(field);
  renderInlinePreview(field,row);
}
function renderInlinePreview(field,row,exitCell){
  let bar=active.node.querySelector('.inline-math-tools');
  if(!row){bar?.remove();macInlineFloat?.watch(null);return}
  if(!bar){
    bar=document.createElement('div');
    bar.className='inline-math-tools';
    bar.setAttribute('role','group');
    bar.setAttribute('aria-label','行内公式工具');
    const preview=document.createElement('span');
    preview.className='inline-preview';
    preview.setAttribute('aria-label','行内公式预览');
    const done=document.createElement('button');
    done.type='button';
    done.className='equation-done';
    done.textContent='完成 ✓';
    done.onmousedown=e=>e.preventDefault();
    done.onclick=e=>{
      e.stopPropagation();
      if(exitCell)return exitCell();
      if(field===active?.field&&!pageBusy&&!composing)finish(false);
    };
    if(macInlineFloat){
      const actions=document.createElement('span');
      actions.className='mac-formula-actions';actions.append(done);
      bar.append(preview,actions);
    }else bar.append(preview,done);
    active.node.append(bar);
  }
  const preview=bar.querySelector('.inline-preview');
  if(row.html)preview.innerHTML=row.html;
  else if(row.commandStart)preview.textContent=row.start===row.end?'输入公式…':'输入 TeX 命令…';
  else showTexIssue(preview,field,row,row.issue);
  macInlineFloat?.watch(bar,exitCell?field:null);
  return bar;
}
hooks.start.push(()=>hooks.update.push(refreshInlinePreview));
document.addEventListener('selectionchange',()=>{
  const field=active?.field;
  if(!field||!state.inline||document.activeElement!==field||composing||pageBusy||state.raw||state.readOnly)return;
  if(currentInlineFormula(field)!==active.inlineEquation)styleField();
});
