// The document owns one definition catalog. Pass only labels occurring in
// each rendering request; large manuscripts may contain thousands of names.
function referenceDefinitions(){
  const labels=new Map();
  let units=0;
  const key=label=>label.trim().replace(/[ \t\r\n]+/g,' ').toLowerCase();
  function add(row){
    const id=key(row.label);
    if(!id||labels.has(id))return;
    if(labels.size>=16384||(units+=id.length+row.dest.length+row.title.length)>1048576)
      throw Error('引用链接超过 16,384 项或内容过长');
    labels.set(id,row);
  }
  function collect(text){
    if(!text.includes(']:'))return;
    for(const row of call({op:'scanReferences',text}))add(row);
  }
  function select(text){
    if(!labels.size||!text.includes('['))return;
    const selected=new Map();
    for(const match of text.matchAll(/\[((?:[^\[\]\\]|\\.){1,999})\]/gu)){
      const id=key(match[1]),row=labels.get(id);
      if(row)selected.set(id,[row.dest,row.title]);
    }
    return selected.size?Object.fromEntries(selected):undefined;
  }
  return {collect,add,select,get:label=>labels.get(key(label)),get size(){return labels.size}};
}
