// A single text node keeps WebKit's wrapping identical to the textarea.
// Splitting commands into spans can change the break before punctuation
// or a CJK character. Highlight ranges are inert and contain no HTML.
const paintMacTex=(()=>{
  const supported=desktop&&typeof Highlight==='function'&&!!globalThis.CSS?.highlights&&
    CSS.supports('selector(:has(+div))')&&CSS.supports('selector(::highlight(tex-command))');
  if(!supported)return ()=>{};
  // A block can disappear on a mode change, scrolling or normal completion.
  // Release every live Range as soon as its corresponding layer is removed.
  customElements.define('rill-tex-ink',class extends HTMLElement{
    connectedCallback(){
      this.marks?.forEach((ranges,key)=>CSS.highlights.set(key,ranges));
    }
    disconnectedCallback(){
      this.marks?.forEach((ranges,key)=>{
        if(CSS.highlights.get(key)===ranges)CSS.highlights.delete(key);
      });
    }
  });
  // WebKit draws marked text, underlines and candidates directly.
  // compositionend calls styleField, including on cancellation.
  paper.addEventListener('compositionstart',event=>{
    if(event.target===active?.field)active.node.querySelector('.mac-tex-ink')?.remove();
  },true);
  return (field,range)=>{
    const node=field.parentElement,old=node.querySelector(':scope > .mac-tex-ink');
    const source=field.value;
    if(source.length>16384||/[\u0590-\u08ff\u202a-\u202e\u2066-\u2069]/.test(source)||
       composing||!node.querySelector('.mac-equation')){
      old?.remove();return;
    }
    if(old?.textContent===source)return;
    const spans=call({op:'texSource',text:source.slice(range.start,range.end)});
    if(!spans){old?.remove();return}
    const layer=document.createElement('rill-tex-ink');
    layer.className='mac-tex-ink';
    layer.setAttribute('aria-hidden','true');
    const text=document.createTextNode(source);
    layer.append(text);
    const marks=layer.marks=new Map();
    function token(a,b,kind){
      if(a>=b)return;
      const name='tex-'+kind;
      if(!marks.has(name))marks.set(name,new Highlight());
      const r=document.createRange();
      r.setStart(text,a);r.setEnd(text,b);
      marks.get(name).add(r);
    }
    token(0,range.start,'marker');
    for(const [a,b,kind] of spans)token(range.start+a,range.start+b,kind);
    token(range.end,source.length,'marker');
    if(old)old.replaceWith(layer);else field.after(layer);
  };
})();
