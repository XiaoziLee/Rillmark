// Measure the detached print projection in two batches, never the live
// editor. The print dialog can change both paper size and orientation
// after beforeprint, so leave the final width to the print container.
function fitPrintedEquations(article){
  if(!CSS.supports('container-type','inline-size')||!CSS.supports('width','1cqi'))return;
  const math=[],slots=[];
  for(const formula of article.querySelectorAll('math')){
    if(formula.parentElement?.closest('math'))continue;
    if(formula.getAttribute('display')==='block'){
      if(formula.parentNode!==article)continue;
      const box=document.createElement('div');
      box.className='rm-print-equation';
      if(formula.classList.contains('rm-print-break'))box.classList.add('rm-print-break');
      slots.push({placeholder:box,limit:box});
    }else{
      let column=formula.closest('p,li,h1,h2,h3,h4,h5,h6,blockquote,td,th,.rm-print-line');
      if(!column)continue;
      if(column.matches('td,th')){
        // The cell itself participates in table sizing. Contain only its
        // contents so the query width excludes borders and both paddings.
        const line=document.createElement('div');
        while(column.firstChild)line.append(column.firstChild);
        column.append(line);
        column=line;
      }
      // Keep the inline position and formatting ancestors. The local line
      // may be narrower than the sheet inside quotes or nested lists.
      column.classList.add('rm-print-line');
      formula.classList.add('rm-print-inline');
      slots.push({placeholder:document.createComment(''),limit:formula});
    }
    math.push(formula);
  }
  if(!math.length)return;
  const ruler=document.createElement('div');
  ruler.className='rm-measure-equations';
  ruler.setAttribute('aria-hidden','true');
  math.forEach((formula,i)=>{
    formula.replaceWith(slots[i].placeholder);
    ruler.append(formula);
  });
  try{
    document.body.append(ruler);
    const widths=Array.from(math,formula=>formula.getBoundingClientRect().width/20);
    // Engines can impose a minimum script size. Measure long indexed
    // formulas once more near their small-print size, in a single batch.
    ruler.classList.add('rm-measure-small');
    math.forEach((formula,i)=>{
      widths[i]=Math.max(widths[i],formula.getBoundingClientRect().width/8);
    });
    widths.forEach((width,i)=>{
      if(width>0&&Number.isFinite(width)){
        slots[i].limit.style.setProperty('--rm-print-limit',(97/width).toFixed(6)+'cqi');
      }
    });
  }finally{
    // Keep real MathML and all IDs in their original order.
    math.forEach((formula,i)=>{
      const {placeholder,limit}=slots[i];
      if(limit===formula)placeholder.replaceWith(formula);
      else placeholder.append(formula);
    });
    ruler.remove();
  }
}
