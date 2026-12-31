// An inline MathML box permits a line break on either side even with
// line-break:strict. Group just the touching punctuation with that box.
// Never put a word joiner in the document, clipboard, or searchable text.
function macMathPhrases(root,offsets,watch=watchMacMathStrip,atoms){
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
  for(const math of atoms??root.querySelectorAll('math:not([display=block])')){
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
    watch(strip);
  }
}
hooks.mount.push((node,b)=>{
  if(b.kind!=='math'&&b.html?.includes('<math'))macMathPhrases(node);
});

// A heading or list can contain its own horizontally scrolled equations.
// Verify one-to-one ancestry before touching the live tree. Rebuild all
// siblings (including task buttons with source-specific click handlers).
function inlineContainers(sheet,view,old,boxes){
  const mapped=new Map([[view,sheet]]),held=new Set([sheet]),parents=new Set([view]);
  const allowed=view.classList.contains('mac-cell-sheet')?'strong,em,u,del,mark,sub,sup,kbd,a':
    'h1,h2,h3,h4,h5,h6,blockquote,ul,ol,li,div';
  for(const [i,box] of boxes.entries()){
    let next=box,prior=old[i];
    while(!mapped.has(next)){
      if(!prior||held.has(prior))return;
      if(next!==box&&(!next.matches(allowed)||
          !next.cloneNode(false).isEqualNode(prior.cloneNode(false))))return;
      mapped.set(next,prior);held.add(prior);
      next=next.parentNode;prior=prior.parentNode;
      parents.add(next);
    }
    if(mapped.get(next)!==prior)return;
  }
  return ()=>{
    for(const next of parents){
      const prior=mapped.get(next);
      for(const child of [...prior.childNodes])if(!held.has(child))child.remove();
      let before=prior.firstChild;
      for(const child of [...next.childNodes]){
        if(mapped.has(child))before=mapped.get(child).nextSibling;
        else prior.insertBefore(child,before);
      }
    }
  };
}

// Keep the actual scroll boxes in place while typing ordinary prose.
// Compare the complete, newly rendered phrase, including both flanks of
// punctuation. Never reuse a changed glyph, selection or delimiter.
function retainMacInline(sheet,view,boxes,pictures,offsets,formulas){
  if(!sheet||!boxes.length&&!pictures.length)return false;
  // Keep both types of box in visual order. Empty picture placeholders
  // exist only in the candidate sheet, before starting any new loads.
  const structured=view.classList.contains('mac-structured');
  if(structured!==sheet.classList.contains('mac-structured'))return false;
  const selector=structured?'.mac-math-strip,.inline-typeset-image':
    ':scope > .mac-math-strip,:scope > .inline-typeset-image';
  const old=[...sheet.querySelectorAll(selector)];
  if(pictures.length){
    const ordered=[...view.querySelectorAll(selector)];
    if(ordered.length!==boxes.length+pictures.length)return false;
    boxes=ordered;
  }
  if(old.length!==boxes.length)return false;
  const commit=structured&&inlineContainers(sheet,view,old,boxes);
  if(structured&&!commit)return false;
  // A selection can replace the caret with highlighted text and move
  // punctuation into spans. Keep the MathML mounted as long as the
  // characters on each side and the expression itself stay identical.
  const changes=new Map();
  function edges(phrase,atom){
    let left='',right='',past=false;
    for(const child of phrase.childNodes){
      if(child===atom){past=true;continue}
      if(child.nodeType!==3&&!child.matches('.mac-text-selection,.inline-caret'))return;
      if(past)right+=child.textContent;
      else left+=child.textContent;
    }
    return [left,right];
  }
  for(const [i,box] of boxes.entries()){
    if(box.picture){
      const a=box.picture.image,b=old[i].picture?.image;
      const caption=box.previousSibling?.classList?.contains('mac-picture-source')&&old[i].firstElementChild?.localName==='img';
      if(!b||!old[i].classList.contains('inline-typeset-image')||a.path!==b.path||
         !caption&&(a.title!==b.title||a.alt!==b.alt)||
         box.classList.contains('mac-text-selection')!==old[i].classList.contains('mac-text-selection')||
         a.size?.width!==b.size?.width||a.size?.height!==b.size?.height||a.size?.zoom!==b.size?.zoom)return false;
      continue;
    }
    if(old[i].picture)return false;
    const phrase=box.firstElementChild;
    if(!structured&&box.parentNode!==view)return false;
    const prior=old[i].firstElementChild;
    const a=prior?.querySelector(':scope > .inline-typeset-math');
    const b=phrase.querySelector(':scope > .inline-typeset-math');
    // The projection stores the parser's serialized MathML. Verify the
    // actual live tree against it, without parsing a throwaway copy.
    if(!a||!formulas.has(b)||a.childNodes.length!==1||
       sourceMathHTML(a.firstElementChild)!==formulas.get(b))return false;
    const left=edges(prior,a),right=edges(phrase,b);
    if(!left||!right||left[0]!==right[0]||left[1]!==right[1])return false;
    changes.set(box,{a,b});
  }
  for(const [i,box] of boxes.entries()){
    if(box.picture){
      const img=old[i].firstElementChild;
      if(img?.localName==='img'){
        const {alt,title}=box.picture.image;
        if(img.alt!==alt)img.alt=alt;
        if(img.title!==title)img.title=title;
      }
      old[i].picture=box.picture;offsets.set(old[i],offsets.get(box));continue;
    }
    const {a,b}=changes.get(box);
    if(a.className!==b.className)a.className=b.className;
    offsets.set(a,offsets.get(b));
    // Move only the new caret and selection spans. They already carry
    // offsets in the edited source, including nested punctuation.
    while(a.previousSibling)a.previousSibling.remove();
    while(a.nextSibling)a.nextSibling.remove();
    while(b.previousSibling)a.before(b.parentNode.firstChild);
    while(b.nextSibling)a.after(b.parentNode.lastChild);
  }
  if(commit)commit();
  else{
    for(const child of [...sheet.childNodes]){
      if(!child.picture&&!child.classList?.contains('mac-math-strip'))child.remove();
    }
    let index=0;
    for(const child of [...view.childNodes]){
      if(child===boxes[index])index++;
      else sheet.insertBefore(child,old[index]??null);
    }
  }
  sheet.className=view.className;sheet.layout=view.layout;
  return true;
}
