let equationTags=mathPreferences.defaults().tags;
state.inline=mathPreferences.defaults().inline;
function renderDocument(){
  const syntax=desktop&&window.__rillMac===true&&state.text.includes('[^')?
    {...syntaxFeatures,writingNotes:true}:syntaxFeatures;
  return call({op:'render',text:state.text,inline:state.inline,tags:equationTags,syntax});
}
// Each section owns local UTF-16 offsets. Do not join Markdown across section
// boundaries or hand cached blocks to the viewport, which mutates their ranges.
let mathWindow=null;
function usesMathContext(text){
  return /\\(?:eqref|ref|newcommand|renewcommand|providecommand|gdef|def|DeclareMathOperator)\b/.test(text);
}
// Preparing an ordered batch does not render it. An active paragraph can
// verify its Markdown slots against the same batch before requesting TeX.
function prepareMathRun(run,runs,store,meta){
  const {text,inline}=state,tags=equationTags,physics=syntaxFeatures.physics;
  if(mathWindow?.runs!==runs||mathWindow.text!==text||mathWindow.inline!==inline||mathWindow.tags!==tags||mathWindow.physics!==physics){
    clearTimeout(mathWindow?.timer);
    clearTimeout(mathWindow?.local?.timer);
    const previous=mathWindow?.store===store&&mathWindow.inline===inline?mathWindow.local:null;
    mathWindow={runs,store,meta,text,inline,tags,physics,previous};
  }
  const source=r=>text.slice(r.start,r.end);
  const candidate=r=>mathCandidate(source(r),inline,r);
  if(!candidate(run))return false;
  mathWindow.shared??=tags!=='none'||usesMathContext(text)||
    !!(store.pieces?.[0]?.page&&/\\[a-zA-Z]/.test(text));
  if(!mathWindow.shared)return false;
  if(!mathWindow.parts)prepareMathGroups(mathWindow,runs.filter(candidate));
  return true;
}
function renderMathRun(run,runs,store,meta,editing){
  // An editor request has already prepared the batch to try a rebase.
  const shared=editing||prepareMathRun(run,runs,store,meta);
  const {text,inline,tags}=mathWindow;
  const raw=text.slice(run.start,run.end);
  const plain=()=>call({op:'render',text:raw,inline,tags,references:referenceIndex.select(raw),syntax:{...syntaxFeatures,fragment:true}});
  const visible=items=>{
    if(raw.includes('['))referenceIndex.visible(mathWindow,run,raw,items);
    return items;
  };
  if(!shared)return visible(plain());
  let items;
  if(editing)items=renderMathGroups(mathWindow,run,true,editing);
  else{
    if(!mathWindow.groups?.get(run))renderMathGroups(mathWindow,run);
    items=mathWindow.groups.get(run)?.map(b=>({...b}))??plain();
  }
  if(store.pieces?.length){
    if(items.some(b=>/data-equation="[^"]*">\(?\?\?/.test(b.html)))mathWindow.missing=true;
    if(!scheduleLocalMath(mathWindow))scheduleMathScan(mathWindow,mathIndex(store));
  }
  return visible(items);
}
function streamPreview(kind='math'){
  if(!(state.large||state.dense)||!flow.ownsRanges(mathWindow))return;
  const {runs,store,meta}=mathWindow;
  const run=runs.find(r=>r.start<=active.start&&r.end>active.start);
  if(run)return renderMathRun(run,runs,store,meta)
    .find(b=>b.kind===kind&&run.start+b.start===active.start);
}
function normalMathPreview(field){
  if(equationTags==='none'&&!usesMathContext(state.text))return;
  if(state.text.length<64000)return renderDocument().find(b=>b.kind==='math'&&b.start===active.start);
  const [group]=call({op:'mathRuns',tags:equationTags,inline:state.inline,math:{runs:[field.value],...mathContext(active)}});
  return group.find(b=>b.kind==='math');
}
function mathContext(span){
  // Only this field changes during an edit. Capture the remaining Markdown
  // once, rather than rebuilding the entire document on each keystroke.
  if(!span.mathContext){
    const before=[],after=[];
    const [rows]=call({op:'mathRuns',inline:state.inline,math:{scan:true,runs:[state.text]}});
    for(const [offset,tex,block] of rows){
      if(offset<span.start)before.push([tex,block]);
      else if(offset>=span.end)after.push([tex,block]);
    }
    span.mathContext={before,after};
  }
  return span.mathContext;
}
const displaySource='$$\n\n$$';
const bracketSource='\\[\n\n\\]';
// Return UTF-16 offsets inside the delimiters. A click on typeset math
// should resume input at the end of the expression, before the closing line.
function equationBounds(text){
  let start,end;
  const open=/^\s*(\$\$|\\\[)/.exec(text);
  if(open){
    const body=text.trimEnd();
    if(!body.endsWith(open[1]==='$$'?'$$':'\\]'))return;
    start=open[0].length;
    end=body.length-2;
    if(end<start)return;
    if(text[start]==='\n')start++;
  }else{
    if(!/^ {0,3}(?:~{3,}|\x60{3,})[ \t]*math[ \t]*\n/i.test(text))return;
    const fence=completeFence(text);
    if(!fence)return;
    start=fence.body;end=fence.close;
  }
  if(end>start&&text[end-1]==='\n')end--;
  return {start,end};
}
function updateMathPreview(field){
  // A provisional source span can still be part of an earlier code fence.
  if(sourceFragment(active.block))return;
  const node=active.node;
  let panel=node.querySelector('.equation');
  const range=equationBounds(field.value);
  if(!range){
    node.querySelector('.mac-tex-ink')?.remove();
    node.querySelector('.equation-tools')?.remove();
    panel?.remove();
    if(panel)field.setAttribute('aria-label','编辑段落');
    return;
  }
  if(!panel){
    const mac=desktop&&window.__rillMac===true;
    const bar=document.createElement('div');
    bar.className=mac?'equation-tools mac-equation':'equation-tools';
    bar.setAttribute('role','group');
    bar.setAttribute('aria-label','公式工具');
    const name=document.createElement('strong');
    name.textContent=mac?'Math':'LaTeX';
    panel=document.createElement('div');
    panel.className='equation';
    const done=document.createElement('button');
    done.className='equation-done';
    done.textContent=mac?'✓':'完成 ✓';
    done.title=mac?'完成公式（Esc），按 ⌘ Return 继续下一段':'完成公式 (Esc)，按 ⌘/Ctrl + Enter 继续下一段';
    if(mac)done.setAttribute('aria-label','完成公式');
    done.onmousedown=e=>e.preventDefault();
    done.onclick=e=>{
      e.stopPropagation();
      if(active?.field===field&&!composing&&!pageBusy)finish(false);
    };
    const preview=document.createElement('div');
    preview.className='equation-preview';
    preview.setAttribute('aria-label','公式预览');
    field.setAttribute('aria-label','编辑 LaTeX 公式');
    bar.append(name,done);
    node.prepend(bar);
    panel.append(preview);
    node.append(panel);
  }
  // Only share a row with a short, isolated opening delimiter. Leave
  // the native textarea (including both delimiters and IME range) intact.
  if(desktop&&window.__rillMac===true){
    paintMacTex(field,range);
    node.querySelector('.mac-equation')?.classList.toggle('delimiter-row',/^(?:\$\$|\\\[)\n/.test(field.value));
  }
  const body=panel.lastChild,macCard=node.querySelector('.mac-equation');
  if(!field.value.slice(range.start,range.end).trim()){
    if(macCard)previousMacFormula(body,true);
    body.textContent='输入 LaTeX 公式';
    return;
  }
  // Resolve the active block in document order for references and numbering.
  // Avoid a full conversion on every keystroke in lengthy documents.
  const b=(state.large||state.dense?streamPreview():normalMathPreview(field))
    ||call({op:'render',text:field.value,inline:state.inline}).find(b=>b.kind==='math');
  const valid=b?.html.includes('<math');
  if(macCard)previousMacFormula(body,valid);
  if(valid)body.innerHTML=b.html;
  else showTexIssue(body,field,range,displayIssue(field));
  if(macCard)watchMacFormula(body);
}
hooks.update.push(updateMathPreview);
hooks.key.push((e,key,mod)=>{
  const f=active?.field;
  if(!f||f!==e.target||state.raw||sourceFragment(active.block)||key!=='enter'||mod||e.shiftKey)return false;
  const s=f.value;
  if((s==='$$'||s==='\\[')&&f.selectionStart===2){
    e.preventDefault();
    const before=active.start+2,after=active.start+3;
    editCommands.record([before,before,'none'],[after,after,'none'],
      ()=>replaceActive(s==='$$'?displaySource:bracketSource));
    draw(after);
    return true;
  }
  if(equationBounds(s)){
    e.preventDefault();
    format('insert','\n');
    return true;
  }
  return false;
});
hooks.start.push(()=>{
  button('#tools','∑ 公式',desktop&&window.__rillMac===true?'插入块公式 (⌘⌥B 或 $$ 后按回车)':'插入块公式 ($$ 后按回车)',()=>insertBlock(displaySource,3),'formula');
  const toggle=button('#tools','行内公式','解析行内 $…$ 或 \\(…\\)，切换不修改原文',()=>{
    state.inline=!state.inline;
    toggle.setAttribute('aria-pressed',String(state.inline));
    draw();
  },'inline');
  toggle.setAttribute('aria-pressed',String(state.inline));
});

hooks.start.push(()=>{
  const tags=document.createElement('select');
  tags.id='equation-tags';
  tags.title='块公式的自动编号方式，手写标签保留';
  tags.setAttribute('aria-label','公式编号');
  for(const [value,name] of mathPreferences.modes){
    tags.add(new Option(name,value));
  }
  tags.value=equationTags;
  $('#inline').after(tags);
  const refresh=button('#tools','↻','重新排版公式并刷新编号和引用',()=>{
    if(state.raw||composing||pageBusy||switching)return;
    if(active&&!active.field)return notify('请先完成当前表格或图片的编辑');
    const field=active?.field,dir=field?.selectionDirection;
    const [a,b]=selection();
    clearMathCache();
    if(field){
      const at=active.start;
      draw(at+a,at+b,{still:true});
      if(active?.field)active.field.setSelectionRange(at+a-active.start,at+b-active.start,dir);
    }else draw();
    notify(state.large?'已重新排版当前区域，继续核对跨段引用':'已重新排版公式、编号与引用');
  },'equation-refresh');
  refresh.setAttribute('aria-label',refresh.title);
  tags.after(refresh);
  tags.onchange=()=>{
    equationTags=tags.value;
    if(!state.raw)draw();
  };
});
