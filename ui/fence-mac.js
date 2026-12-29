// The native textarea still owns composition, selection and history. Its
// first and last physical lines are clipped only while editing the body.
function installMacFence(highlight){
  if(!desktop||window.__rillMac!==true||!CSS.supports('height','1lh'))return;
  const supported=(text,info)=>info&&info.body<info.close&&info.body<=20&&
    text.length-info.close<=12&&text.length<=65536&&!text.startsWith(' ')&&
    !text.slice(0,info.body).includes('\t')&&!/^(math|mermaid|sequence|flow)$/i.test(info.language);
  hooks.mount.push((node,b)=>{
    if(b.kind!=='code'||b.literal||b.end-b.start>65536)return;
    const text=state.text.slice(b.start,b.end);
    if(supported(text,completeFence(text)))node.classList.add('mac-code-reading');
  });
  function paint(field){
    if(field!==active?.field||active.block.kind!=='code'||active.block.literal||
       state.raw||composing)return;
    const node=active.node,text=field.value,info=completeFence(text);
    active.macFence=()=>paint(field);
    let layer=node.querySelector('.mac-code-layer');
    if(!supported(text,info)||node.matches('.numbered,.fence-scroll')||
       field.selectionStart<info.body||field.selectionEnd>info.bodyEnd){
      layer?.remove();node.classList.remove('mac-code-body');return;
    }
    if(layer?.source===text)return;
    if(!layer){
      layer=document.createElement('pre');
      layer.className='mac-code-layer';
      layer.setAttribute('aria-hidden','true');
      field.before(layer);
    }
    const code=document.createElement('code');
    code.textContent=text.slice(info.body,info.bodyEnd);
    if(info.language)highlight(code,info.language,{chars:65536,spans:4096});
    layer.replaceChildren(code);
    layer.source=text;
    node.classList.add('mac-code-body');
    node.classList.toggle('mac-code-eol',text.endsWith('\n'));
  }
  hooks.update.push(paint);
  // A deletion at the body boundary must not silently join the code with
  // a hidden delimiter. First expose that line, leaving all bytes intact.
  paper.addEventListener('beforeinput',event=>{
    const field=event.target;
    if(!active?.macFence||field!==active.field||!active.node.classList.contains('mac-code-body')||
       !event.cancelable||event.defaultPrevented||event.isComposing||composing||
       field.selectionStart!==field.selectionEnd||!event.inputType.startsWith('delete'))return;
    const info=completeFence(field.value);
    if(!info)return;
    const back=event.inputType.endsWith('Backward')&&field.selectionStart===info.body;
    if(!back&&!(event.inputType.endsWith('Forward')&&field.selectionStart===info.bodyEnd))return;
    event.preventDefault();
    const pos=back?info.body-1:info.close;
    field.setSelectionRange(pos,pos);markCaret();paint(field);
  },true);
  document.addEventListener('selectionchange',()=>active?.macFence?.());
  paper.addEventListener('compositionstart',e=>{
    if(active?.macFence&&active.field===e.target)active.node.classList.add('mac-code-marked');
  },true);
  paper.addEventListener('compositionend',e=>{
    if(active?.macFence&&active.field===e.target)active.node.classList.remove('mac-code-marked');
  },true);
}
