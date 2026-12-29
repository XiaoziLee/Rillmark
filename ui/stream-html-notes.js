// Footnote numbering is document-wide. Keep identifiers and counters only.
// The second pass consumes occurrences in order, including table body batches.
function streamHtmlNotes(){
  const records=new Map(),order=[],template=document.createElement('template');
  const markers='span.footnote-ref[data-label],aside.footnote[data-label]';
  let count=0,units=0,ready=false;
  function collect(html){
    if(!html.includes('data-label='))return;
    template.innerHTML=html;
    for(const el of template.content.querySelectorAll(markers)){
      const id=el.dataset.label.toLowerCase();
      if(++count>32768||(units+=id.length)>1048576)
        throw Error('脚注及引用超过 32,768 处或标签过长，请分章导出');
      if(!records.has(id))records.set(id,{refs:0,defs:0,sent:0,published:0});
      const entry=records.get(id);
      if(el.matches('aside'))entry.defs++;
      else if(++entry.refs===1)order.push(entry);
    }
    template.content.replaceChildren();
  }
  function prepare(){
    let number=0;
    for(const entry of order)if(entry.defs)entry.number=++number;
    ready=true;
  }
  const stale=()=>{throw Error('导出时脚注已改变，请重试')};
  function caption(root){
    for(const ref of root.querySelectorAll('span.footnote-ref[data-label]')){
      const number=records.get(ref.dataset.label.toLowerCase())?.number;
      ref.textContent=number??'[^'+ref.dataset.label+']';
    }
  }
  function project(root){
    if(!ready)return;
    for(const el of root.querySelectorAll(markers)){
      const label=el.dataset.label;
      const record=records.get(label.toLowerCase());
      if(!record)stale();
      const n=record.number;
      if(el.matches('aside')){
        if(++record.published>record.defs)stale();
        el.querySelectorAll(':scope > .footnote-back').forEach(back=>back.remove());
        const sup=el.querySelector(':scope > sup');
        if(!sup)stale();
        delete el.dataset.note;
        if(!n||record.published>1){sup.textContent=label;continue}
        el.id='rm-note-'+n;el.setAttribute('role','doc-footnote');
        sup.textContent=n;
        const links=document.createDocumentFragment();
        for(let i=1;i<=record.refs;i++){
          const a=document.createElement('a');
          a.className='footnote-back';a.setAttribute('role','doc-backlink');
          a.setAttribute('aria-label','返回脚注 '+n+' 的第 '+i+' 处引用');
          a.setAttribute('href','#rm-noteref-'+n+'-'+i);
          a.textContent='↩'+(record.refs>1?i:'');
          links.append(a);
        }
        sup.after(links);
      }else{
        if(++record.sent>record.refs)stale();
        if(!n){el.replaceWith('[^'+label+']');continue}
        // A reference inside a Markdown link must not produce nested links.
        const inside=el.closest('a');
        const ref=document.createElement(inside?'span':'a');
        ref.className='footnote-ref';ref.id='rm-noteref-'+n+'-'+record.sent;
        if(!inside){
          ref.setAttribute('href','#rm-note-'+n);
          ref.setAttribute('role','doc-noteref');
        }
        ref.setAttribute('aria-label','脚注 '+n);
        const sup=document.createElement('sup');sup.textContent=n;ref.append(sup);
        el.replaceWith(ref);
      }
    }
  }
  function finish(){
    if(ready)for(const record of records.values()){
      if(record.sent!==record.refs||record.published!==record.defs)stale();
    }
    records.clear();order.length=0;
  }
  return {collect,prepare,project,caption,finish};
}
