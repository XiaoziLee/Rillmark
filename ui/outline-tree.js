// Appended scan batches extend the stack. Omitted heading levels do not
// create synthetic parents. Titles are not unique, even within a chapter.
function outlineTree(){
  const exceptions=new Set(),occurrences=new Map();
  let source,entries=[],parents=[],foldNew=false;
  function sync(rows){
    if(source!==rows||entries.length>rows.length){
      source=rows;entries=[];parents=[];occurrences.clear();
    }
    for(let i=entries.length;i<rows.length;i++){
      const row=rows[i];
      while(parents.length&&parents.at(-1).row.level>=row.level)parents.pop();
      const parent=parents.at(-1);
      if(parent)parent.branch=true;
      const base=row.level+' '+row.key;
      const occurrence=(occurrences.get(base)??0)+1;
      occurrences.set(base,occurrence);
      const id=occurrence+' '+base;
      const entry={parent,id,row,depth:parents.length,index:i,branch:false};
      entries.push(entry);
      parents.push(entry);
    }
  }
  function at(position){
    let i=0,j=entries.length;
    while(i<j){
      const mid=(i+j)>>1,row=entries[mid].row;
      if(row.page<position.page||row.page===position.page&&row.offset<=position.offset)i=mid+1;
      else j=mid;
    }
    return entries[i-1];
  }
  function view(query,flat){
    if(query)return entries.filter(entry=>entry.row.key.includes(query));
    if(flat||(!foldNew&&!exceptions.size))return entries;
    const visible=[];
    let depth=Infinity;
    for(const entry of entries){
      if(entry.depth>depth)continue;
      visible.push(entry);
      depth=isFolded(entry)?entry.depth:Infinity;
    }
    return visible;
  }
  function fold(entry,close){
    if(close===foldNew)exceptions.delete(entry.id);
    else exceptions.add(entry.id);
  }
  function isFolded(entry){return foldNew!==exceptions.has(entry.id)}
  function all(close){
    exceptions.clear();foldNew=close;
  }
  return {sync,at,view,fold,all,isFolded};
}
