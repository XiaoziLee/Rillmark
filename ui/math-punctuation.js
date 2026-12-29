// An inline MathML box permits a line break on either side even with
// line-break:strict. Group just the touching punctuation with that box.
// Never put a word joiner in the document, clipboard, or searchable text.
function macMathPhrases(root,offsets){
  if(!desktop||window.__rillMac!==true||!state.inline||state.raw)return;
  const open=/[（［【〈《「『〔〖“‘(]+$/u,close=/^[，。！？；：、）》〉」』】〕〗］”’％…,.!?:;)]+/u;
  function split(text,at){
    const tail=text.splitText(at),from=offsets?.get(text);
    if(typeof from==='number')offsets.set(tail,from+at);
    return tail;
  }
  function collect(span,before){
    const side=before?'previousSibling':'nextSibling';
    const move=item=>before?span.prepend(item):span.append(item);
    // A visual caret or selection edge can split a run such as "）。".
    for(let left=6;left>0;){
      let outer=span[side];
      const caret=outer?.classList?.contains('inline-caret')?outer:null;
      if(caret)outer=caret[side];
      const marked=outer?.classList?.contains('mac-text-selection')&&outer.childNodes.length===1;
      const text=marked?outer.firstChild:outer;
      if(text?.nodeType!==3)break;
      const sample=before?text.data.slice(-left):text.data.slice(0,left);
      const size=sample.match(before?open:close)?.[0].length;
      if(!size)break;
      let item=outer;
      if(size<text.length){
        const tail=split(text,before?text.length-size:size);
        const part=before?tail:text;
        if(marked){
          item=outer.cloneNode(false);item.append(part);
        }else item=part;
      }
      if(caret)move(caret);
      move(item);left-=size;
      if(item!==outer&&marked)break;
    }
  }
  for(const math of root.querySelectorAll('math:not([display=block])')){
    if(math.closest('.mac-math-phrase,pre,code,.inline-math-tools'))continue;
    let atom=math.closest('.inline-typeset-math')??math;
    while(atom.parentElement?.matches('strong,em,del,u,mark,a')&&atom.parentElement.childNodes.length===1)
      atom=atom.parentElement;
    const span=document.createElement('span');
    atom.before(span);span.append(atom);
    collect(span,true);collect(span,false);
    const strip=document.createElement('span');
    strip.className='mac-math-strip';
    span.className='mac-math-phrase';
    span.before(strip);strip.append(span);
    watchMacMathStrip(strip);
  }
}
hooks.mount.push((node,b)=>{
  if(b.kind!=='math'&&b.html?.includes('<math'))macMathPhrases(node);
});
