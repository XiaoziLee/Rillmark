// Use only the local parser's fixed labels. The document supplies TeX source,
// never HTML or a selector. No diagnostics are placed in the reading view.
function texIssue(root){
  const node=root.querySelector('[data-tex-issue]');
  if(!node)return;
  const [start,end]=node.dataset.texIssue.split(' ').map(Number);
  const reason={
    'unknown command':'未识别的命令',
    'unknown environment':'未识别的环境',
    'expected a different environment name here':'环境名称不匹配',
    'unknown color':'未识别的颜色',
    'a group was never closed':'缺少闭合符号',
    'no matching opening for this':'缺少配对的起始符号',
    'expected an argument here':'缺少参数',
    'expected a delimiter here':'缺少定界符',
    'not allowed in inline math':'请在独立公式中使用',
    'missing braces around this':'此处缺少花括号',
    'expected a column spec here':'请检查列格式',
    'duplicate':'上下标重复',
    'duplicate label':'标签重复',
    'duplicate tag':'编号重复',
    'already defined':'命令已定义',
    'unsupported math symbol':'暂不支持该符号'
  }[node.dataset.texReason]??'请检查此处的公式';
  return {start,end,reason,tex:node.textContent,code:node.dataset.texReason};
}
function displayIssue(field){
  if(field.value.length>32000)return;
  const {group,base}=locatedMath(active,field.value);
  const block=group.find(row=>row.kind==='math'&&row.start===base);
  if(!block)return;
  const view=document.createElement('template');
  view.innerHTML=block.html;
  return texIssue(view.content);
}
function waitForMacCommand(preview,field,cache){
  const label=document.createElement(cache.readFailed?'button':'span');
  if(cache.readFailed){
    label.type='button';
    label.className='tex-retry';
    label.textContent='前文公式未读完，点按重试';
    label.onmousedown=e=>e.preventDefault();
    label.onclick=e=>{
      e.stopPropagation();
      if(!label.isConnected||(field!==active?.field&&!macGridHistory.owns(field))||
         !liveMathWindow(cache)||composing||pageBusy||switching)return;
      cache.readFailed=false;
      waitForMacCommand(preview,field,cache);
      scheduleMathScan(cache,mathIndex(cache.store));
    };
  }else{
    label.className='tex-wait';
    label.setAttribute('aria-busy','true');
    label.textContent='正在读取前文公式…';
  }
  preview.replaceChildren(label);
}
// A partially typed control word can invalidate the entire MathML tree.
// Retry only this short inline expression in isolation, with one inert text
// atom at the parser's precise location. Never serialize a repaired version.
function macDraftMath(body,from,to){
  const marker='RillmarkUnknownTeX';
  const token=body.slice(from,to);
  if(body.length>2048||!/^\\[A-Za-z]{1,64}$/.test(token)||body.includes(marker)||
     /[$\n]|\\(?:newcommand|renewcommand|providecommand|def|label|tag|ref|eqref|href|url)\b/.test(body))return;
  const value='$'+body.slice(0,from)+'\\text{'+marker+'}'+body.slice(to)+'$';
  const [group]=call({op:'mathRuns',inline:true,tags:'none',math:{runs:[value],locate:true}});
  const rows=readInlineRanges(value,{group,base:0});
  if(rows.length!==1||rows[0].start!==1||rows[0].end!==value.length-1||!rows[0].html)return;
  const view=document.createElement('template');
  view.innerHTML=rows[0].html;
  const math=view.content.querySelector('math');
  if(!math||math.querySelector('[id],[href],[data-equation]'))return;
  const matches=Array.from(math.querySelectorAll('mtext')).filter(el=>el.textContent===marker);
  if(matches.length!==1||math.textContent.split(marker).length!==2)return;
  matches[0].textContent=token;
  matches[0].classList.add('mac-tex-unknown');
  return math;
}
function showTexIssue(preview,field,range,issue){
  if(issue?.code==='unknown command'){
    const cache=earlierMacMath();
    if(cache)return waitForMacCommand(preview,field,cache);
  }
  const source=field.value;
  const body=source.slice(range.start,range.end);
  preview.textContent='请检查公式，源码已保留';
  if(!issue||!body.trim()||body.trim()!==issue.tex.trim())return;
  // The three kinds of display delimiter retain different outer newlines.
  const delta=body.indexOf(body.trim())-issue.tex.indexOf(issue.tex.trim());
  const from=Math.min(body.length,Math.max(0,issue.start+delta));
  const to=Math.min(body.length,Math.max(from,issue.end+delta));
  const before=body.slice(0,from).split('\n');
  const column=Array.from(before.at(-1)).length+1;
  const token=body.slice(from,to).trim();
  const label=document.createElement('button');
  label.type='button';
  label.className='tex-issue';
  label.textContent='第 '+before.length+' 行第 '+column+' 列 · '+issue.reason+
    (token&&token.length<40&&!token.includes('\n')?' '+token:'');
  label.title='在公式源码中定位';
  if(macInlineFloat&&issue.code==='unknown command'&&preview.classList.contains('inline-preview')){
    if(!('draft' in range))range.draft=macDraftMath(body,from,to);
    if(range.draft){
      label.title=label.textContent+' · '+label.title;
      label.setAttribute('aria-label',label.title);
      label.classList.add('mac-tex-draft');
      label.replaceChildren(range.draft.cloneNode(true));
    }
  }
  label.onmousedown=e=>e.preventDefault();
  label.onclick=e=>{
    e.stopPropagation();
    if((active?.field!==field&&!macGridHistory.owns(field))||!label.isConnected||field.value!==source||state.raw||state.readOnly||
       composing||switching||pageBusy)return;
    field.focus({preventScroll:true});
    field.setSelectionRange(range.start+from,range.start+to);
    showCaret();
  };
  const info=document.createElement('small');
  info.className='tex-retained';
  info.textContent='点击定位，源码已保留';
  preview.replaceChildren(label,info);
}

// Keep just one successful rendering in the current Mac editing session.
// It is an inert visual reference, never a destination for links, a
// completion preview or the value that will be serialized or exported.
function previousMacFormula(preview,valid){
  const panel=preview.parentNode;
  const previous=panel.querySelector(':scope > .tex-previous');
  if(valid){previous?.remove();return}
  if(previous||!preview.querySelector('math'))return;
  const copy=document.createElement('div');
  copy.className='tex-previous';copy.inert=true;
  copy.setAttribute('aria-hidden','true');
  copy.replaceChildren(...preview.childNodes);
  for(const el of copy.querySelectorAll('[id],[href],[data-equation],[tabindex]')){
    for(const attr of ['id','href','data-equation','tabindex'])el.removeAttribute(attr);
  }
  const caption=document.createElement('small');
  caption.textContent='上次有效预览';
  copy.prepend(caption);preview.before(copy);
  watchMacFormula(copy);
}
