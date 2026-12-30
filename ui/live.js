// Keep the native textarea and its IME session alive. At the end of a
// completed inline expression, paint the same block the reader will see.
// For local Mac selections keep the native range behind its styled text.
const paintLiveField=(()=>{
  function reveal(field){
    if(field===active?.field)localInline.clear(field);
    const node=field?.parentElement;
    if(!node?.classList.contains('live'))return;
    node.classList.remove('live');
    node.querySelector('.typeset')?.remove();
  }
  function paint(field){
    if(localInline.project(field))return;
    reveal(field);
    const s=field.value;
    if(state.raw||composing||sourceFragment(active?.block)||!s||s.length>4096||
       s.includes('\n')||field.getAttribute('aria-controls')==='emoji-list'||
       field.selectionStart!==s.length||field.selectionEnd!==s.length||
       active?.field!==field||s.includes('![')||s.startsWith('$$'))return;
    const alias=mayHaveEmoji(s);
    if(!alias&&!/[#*_~^=>$)`\]]/.test(s))return;
    const runs=call({op:'render',text:s,inline:state.inline});
    if(runs.length!==1||!['heading','paragraph'].includes(runs[0].kind))return;
    const html=runs[0].html;
    const rich=/<(?:h[1-6]|strong|em|del|code|a|math|sup|sub|mark|u|kbd)\b/.test(html);
    if(!rich&&!alias)return;
    const view=document.createElement('div');
    view.className='typeset';
    view.setAttribute('aria-hidden','true');
    view.innerHTML=html;
    if(!rich&&view.textContent.trim()===s.trim())return;
    monoEmoji.project(view);
    if(html.includes('<math'))macMathPhrases(view);
    field.parentElement.append(view);
    field.parentElement.classList.add('live');
  }
  paper.addEventListener('input',e=>{
    if(e.target===active?.field&&!e.isComposing&&!composing)paint(e.target);
  });
  // Mirror only the candidate text. The original native field remains
  // focused and owns replacement, acceptance, cancellation and undo.
  let marked;
  function endMarked(){
    if(!marked)return;
    const {span,selection,caret}=marked;
    if(marked.view)marked.view.replaceWith(marked.sheet);
    else if(selection){
      // Restore the original mapped node if cancellation leaves the same
      // selection and the inline layout cache can be reused.
      span.replaceWith(selection);caret.remove();
    }else span.remove();
    marked=null;
  }
  paper.addEventListener('compositionstart',e=>{
    endMarked();
    const field=e.target;
    if(desktop&&window.__rillMac===true&&field===active?.field&&field===document.activeElement){
      const sheet=active.node.querySelector('.inline-sheet'),layout=sheet?.layout;
      const {value:initial,selectionStart:start,selectionEnd:end}=field;
      if(layout?.source===initial&&layout.start===start&&layout.end===end){
        const span=document.createElement('span');
        span.className='mac-marked-text';
        const caret=sheet.querySelector('.inline-caret');
        if(start===end&&caret&&layout.caret===start){
          caret.before(span);marked={span,field,initial,start,end};
          return;
        }
        const parts=sheet.querySelectorAll('.mac-text-selection'),selection=parts[0];
        if(start<end&&parts.length===1&&selection.classList.length===1&&
           !selection.closest('.inline-mark')&&selection.textContent===initial.slice(start,end)){
          span.textContent=selection.textContent;
          const caret=document.createElement('span');caret.className='inline-caret';
          selection.replaceWith(span,caret);
          marked={span,field,initial,start,end,selection,caret};
          return;
        }
        const preview=localInline.markedRange(sheet);
        if(preview){
          marked={...preview,field,initial,start,end};
          return;
        }
      }
    }
    reveal(field);
  },true);
  paper.addEventListener('compositionupdate',e=>{
    if(marked?.field===e.target)marked.span.textContent=e.data??'';
  });
  paper.addEventListener('input',e=>{
    if(!marked||e.target!==marked.field||!composing)return;
    const {field,initial,start,end:previousEnd,span}=marked;
    const value=field.value,end=value.length-(initial.length-previousEnd);
    if(end<start||!value.startsWith(initial.slice(0,start))||!value.endsWith(initial.slice(previousEnd))){
      endMarked();reveal(field);return;
    }
    span.textContent=value.slice(start,end);
  });
  paper.addEventListener('compositionend',endMarked,true);
  hooks.start.push(()=>resetHooks.push(endMarked));
  paper.addEventListener('compositionend',e=>paint(e.target));
  paper.addEventListener('pointerdown',e=>reveal(e.target),true);
  paper.addEventListener('keydown',e=>{
    if(e.target.closest('.local-format')&&desktop&&window.__rillMac===true&&e.target===active?.field)return;
    if(e.target.closest('.local-format')&&(e.key==='Shift'||
       !e.shiftKey&&/^(ArrowLeft|ArrowRight|Home|End)$/.test(e.key)))return;
    if(e.key.length!==1||e.metaKey||e.ctrlKey)reveal(e.target);
  },true);
  paper.addEventListener('select',e=>{
    const field=e.target;
    if(marked?.field===field)return;
    if(field===active?.field&&(field.selectionStart===field.selectionEnd||desktop&&window.__rillMac===true)&&
       field.parentElement.classList.contains('local-format'))return;
    // Delayed selection events after undo can arrive after new input.
    // Act on the current range, not on the existence of the event.
    if(field===active?.field&&field.selectionStart===field.value.length&&
       field.selectionEnd===field.value.length&&field.parentElement.classList.contains('live'))return;
    reveal(field);
  },true);
  document.addEventListener('selectionchange',()=>{
    const f=active?.field;
    if(f&&f.parentElement.classList.contains('live')&&f.selectionStart!==f.value.length)reveal(f);
  });
  hooks.update.push(field=>{
    if(localInline.project(field))return;
    reveal(field);localInline.schedule();
  });
  return paint;
})();
