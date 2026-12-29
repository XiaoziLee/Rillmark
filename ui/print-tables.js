// Split only rectangular Markdown tables, on the detached print copy.
// Every data cell moves exactly once. Repeating the first column must not
// duplicate footnote anchors or expand rich cell content without a bound.
function groupPrintTables(article,columns){
  if(!Number.isInteger(columns)||columns<3||columns>12)return 0;
  let nodes=50000,units=2*1024*1024,skipped=0;
  const clone=node=>{
    const result=node.cloneNode(false);
    result.removeAttribute('id');
    return result;
  };
  function group(table,width){
    const copies=Math.ceil((width-columns)/(columns-1));
    if(copies*(table.rows.length*2+2)>nodes||
      !table.tHead||!table.tBodies.length||table.caption||table.tFoot||
      table.querySelector('colgroup,table,[rowspan],[colspan]'))return false;
    const sections=[table.tHead,...table.tBodies].map(section=>({
      section,rows:Array.from(section.rows,row=>({row,cells:Array.from(row.cells)}))
    }));
    let extraNodes=1+sections.length,extraText=0;
    for(const {rows} of sections){
      for(const {cells} of rows){
        if(cells.length!==width)return false;
        extraNodes+=2+cells[0].getElementsByTagName('*').length;
        extraText+=cells[0].innerHTML.length;
        if(extraNodes*copies>nodes||extraText*copies>units)return false;
      }
    }
    nodes-=extraNodes*copies;
    units-=extraText*copies;
    const output=document.createDocumentFragment();
    for(let left=columns;left<width;left+=columns-1){
      const part=clone(table);
      for(const {section,rows} of sections){
        const target=clone(section);
        for(const {row,cells} of rows){
          const next=clone(row),key=cells[0].cloneNode(true);
          key.removeAttribute('id');
          for(const node of key.querySelectorAll('[id]'))node.removeAttribute('id');
          next.append(key,...cells.slice(left,left+columns-1));
          target.append(next);
        }
        part.append(target);
      }
      output.append(part);
    }
    table.after(output);
    return true;
  }
  for(const table of article.querySelectorAll('table')){
    const width=table.rows[0]?.cells.length??0;
    if(width>columns&&!group(table,width))skipped++;
  }
  return skipped;
}
