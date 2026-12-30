// A physical table row cannot contain LF. Keep the exact decoded Markdown
// alongside the native field and project only breaks the reader renders.
// The parser and the selection APIs both report UTF-16 offsets.
const macGridLines=(()=>{
  const models=new WeakMap();
  function plan(raw){
    if(!/<br[ \t]*\/?>/i.test(raw))return;
    const spans=call({op:'gridBreaks',text:raw,inline:state.inline});
    if(!spans.length)return;
    let value='',last=0;
    const breaks=spans.map(([start,end])=>{
      value+=raw.slice(last,start);
      const at=value.length;
      value+='\n';last=end;
      return {start,end,at};
    });
    value+=raw.slice(last);
    function source(pos){
      let hidden=0;
      for(const {end,at} of breaks){
        if(at>=pos)break;
        hidden=end-at-1;
      }
      return pos+hidden;
    }
    function field(pos){
      let hidden=0;
      for(const {start,end,at} of breaks){
        if(pos<=start)break;
        if(pos<end)return at;
        hidden=end-at-1;
      }
      return pos-hidden;
    }
    return {raw,value,source,field,breaks};
  }
  function set(input,raw,model){
    if(model)models.set(input,model);
    else models.delete(input);
    const text=model?.value??raw;
    if(input.value!==text)input.value=text;
    if(input.localName==='textarea'){
      const rows=Math.min(12,(model?.breaks.length??0)+1);
      if(input.rows!==rows)input.rows=rows;
      input.parentElement?.style.setProperty('--cell-lines',rows);
    }
  }
  // WebKit can leave a newly focused textarea scrolled to the first
  // line after setSelectionRange(). The table restores the range after
  // focus, and history can replace it again in the same task.
  function followCaret(input){
    let queued=false;
    const reveal=()=>{
      if(queued)return;
      queued=true;
      queueMicrotask(()=>{
        queued=false;
        if(input!==document.activeElement||!input.isConnected||composing||
           input.selectionStart!==input.selectionEnd||input.scrollHeight<=input.clientHeight)return;
        const at=input.selectionStart;
        if(!at){input.scrollTop=0;return}
        if(at===input.value.length){input.scrollTop=input.scrollHeight;return}
        // Measure wrapped text only for a scrolled control with an
        // interior caret. Use the same line mirror as the source view.
        const rect=input.getBoundingClientRect(),style=getComputedStyle(input);
        const y=caretY(input),half=parseFloat(style.lineHeight)/2;
        const top=rect.top+parseFloat(style.paddingTop)+half;
        const bottom=rect.bottom-parseFloat(style.paddingBottom)-half;
        if(y<top-1)input.scrollTop+=y-top;
        else if(y>bottom+1)input.scrollTop+=y-bottom;
      });
    };
    input.addEventListener('focus',reveal);
    input.addEventListener('select',reveal);
    input.addEventListener('compositionend',reveal);
  }
  function create(raw){
    const model=plan(raw);
    const input=document.createElement(model?'textarea':'input');
    if(model){
      input.className='mac-grid-lines';
      followCaret(input);
    }
    else input.type='text';
    set(input,raw,model);
    return input;
  }
  const display=raw=>plan(raw)?.value??raw;
  const position=(raw,pos)=>plan(raw)?.field(pos)??pos;
  function project(raw,a,b,direction){
    const model=plan(raw);
    return {raw,value:model?.value??raw,selection:[model?.field(a)??a,model?.field(b)??b,direction]};
  }
  const raw=input=>models.get(input)?.raw??input.value;
  const previous=(input,text)=>models.get(input)?.value??text;
  const source=(input,pos)=>models.get(input)?.source(pos)??pos;
  const field=(input,pos)=>models.get(input)?.field(pos)??pos;
  const fresh=(input,text)=>raw(input)===text&&previous(input,text)===input.value;
  function update(input,text){
    set(input,text,input.localName==='textarea'?plan(text):undefined);
  }
  // Match the suffix only after the new caret. Otherwise deleting one of
  // two consecutive, differently spelled breaks could rewrite its neighbor.
  function change(input){
    const model=models.get(input),next=input.value;
    if(!model)return next.replaceAll('\n','<br />');
    const {value,raw,source,breaks}=model;
    if(next===value)return raw;
    let a=0,b=value.length,c=next.length;
    while(c>input.selectionEnd&&b&&value[b-1]===next[c-1]){b--;c--}
    while(a<b&&a<c&&value[a]===next[a])a++;
    // A buffered save can deliver changes on both sides of a break at
    // once. Reuse the untouched separators between the edited lines.
    const parts=next.slice(a,c).split('\n');
    const inside=parts.length>1?breaks.filter(x=>x.at>=a&&x.at<b):[];
    let insert=parts[0];
    for(let i=1;i<parts.length;i++){
      const mark=inside[i-1];
      insert+=(mark?raw.slice(mark.start,mark.end):'<br />')+parts[i];
    }
    return raw.slice(0,source(a))+insert+raw.slice(source(b));
  }
  // Plan the change before asking Rust to accept it. In a code span the
  // inserted tag remains literal, so its visible width can still be six.
  function insert(input){
    const before=raw(input),mark='<br />';
    const a=source(input,input.selectionStart),b=source(input,input.selectionEnd);
    const text=before.slice(0,a)+mark+before.slice(b);
    return project(text,a+mark.length,a+mark.length,'none');
  }
  return {create,display,position,source,field,fresh,raw,previous,update,change,insert,project};
})();
