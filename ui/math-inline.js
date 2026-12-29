// Inline source positions come from Markdown events. The temporary ranges
// exist only in this detached rendering, never in saved or exported HTML.
function canLocateInline(kind,text,reading=false){
  return state.inline&&!state.raw&&(reading||!state.readOnly)&&['paragraph','heading','quote','list','table'].includes(kind)
    &&text.length<=32000&&(text.includes('$')||text.includes('\\('))&&!equationBounds(text);
}
function locatedMath(span,text){
  let group,base=0,context={};
  if(state.large||state.dense){
    const run=mathWindow?.runs.find(r=>r.start<=span.start&&r.end>span.start);
    if(run&&text.includes('\\')){
      const {runs,store,meta}=mathWindow;
      renderMathRun(run,runs,store,meta);
      if(mathWindow.parts?.includes(run)){
        group=renderMathGroups(mathWindow,run,true);
        base=span.start-run.start;
      }
    }
  }else if(text.includes('\\')&&usesMathContext(state.text)){
    context=mathContext(span);
  }
  if(!group){
    [group]=call({op:'mathRuns',inline:state.inline,tags:equationTags,math:{runs:[text],locate:true,...context}});
  }
  return {group,base};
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
  try{rows=inlineRanges(block,text).filter(row=>row.html)}catch{return null}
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
// The first keystroke of a command can escape the closing delimiter.
// Retain only the active, previously located pair and its unchanged
// neighbors while the insertion point is immediately before the closer.
function inlineCommandStart(cache,row,field){
  if(!desktop||window.__rillMac!==true||!row||!cache?.rows.includes(row)||
     cache.legacy!==syntaxFeatures.legacy||field.selectionStart!==field.selectionEnd)return;
  const {start,end}=row,old=cache.value,value=field.value,at=field.selectionStart;
  if(at<=start||value[at-1]!=='\\'||at!==end+value.length-old.length||
     value.slice(at)!==old.slice(end))return;
  if(!(old[start-1]==='$'&&old[end]==='$')&&
     !(old.slice(start-2,start)==='\\('&&old.slice(end,end+2)==='\\)'))return;
  // A new slash, or deleting a command name back to its slash. Do not
  // infer a range for pasted markup or an even number of backslashes.
  const inserted=at===end+1&&value.slice(0,at-1)===old.slice(0,end);
  const erased=at<end&&value.slice(0,at)===old.slice(0,at)&&/^[a-zA-Z]+$/.test(old.slice(at,end));
  if(!inserted&&!erased)return;
  let from=at;
  while(from>start&&value[from-1]==='\\')from--;
  if((at-from)%2===0)return;
  const delta=at-end;
  return cache.rows.map(r=>r===row?{start,end:at,commandStart:true}:
    r.start>=end?{...r,start:r.start+delta,end:r.end+delta}:r);
}
function activeInlineRanges(field){
  const value=field.value,legacy=syntaxFeatures.legacy;
  if(active.inlineCache?.value!==value||active.inlineCache.legacy!==legacy){
    const was=active.inlineEquation;
    const rows=inlineCommandStart(active.inlineCache,was,field)??inlineRanges(active,value);
    if(was&&!rows.some(row=>row.start===was.start)){
      const pending=unfinishedInlineGroup(active.inlineCache,was,value);
      if(pending){
        rows.push(pending);
        // The unfinished expression can precede other intact formulas.
        // Rust validates these ranges in document order.
        rows.sort((a,b)=>a.start-b.start);
      }
    }
    active.inlineCache={value,legacy,rows};
  }
  return active.inlineCache.rows;
}
function currentInlineFormula(field){
  if(field.selectionEnd===field.value.length||!canLocateInline(active.block.kind,field.value))return;
  return activeInlineRanges(field).find(row=>field.selectionStart>=row.start&&field.selectionEnd<=row.end);
}
function refreshInlinePreview(field){
  const row=active.inlineEquation=currentInlineFormula(field);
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
  else if(row.commandStart)preview.textContent='输入 TeX 命令…';
  else showTexIssue(preview,field,row,row.issue);
  macInlineFloat?.watch(bar);
}
hooks.start.push(()=>hooks.update.push(refreshInlinePreview));
document.addEventListener('selectionchange',()=>{
  const field=active?.field;
  if(!field||!state.inline||document.activeElement!==field||composing||pageBusy||state.raw||state.readOnly)return;
  if(currentInlineFormula(field)!==active.inlineEquation)styleField();
});
