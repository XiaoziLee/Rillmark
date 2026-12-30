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

// Resolve only labels in this editable fragment, without loading another page.
function inlineReferences(text){
  if(!text.includes('['))return;
  if(state.large||state.dense)return referenceIndex.select(text);
  const source=state.text;
  if(source.length>180000||!source.includes(']:'))return;
  // Reuse the catalog only for one isolated line of ordinary prose.
  // A fence, definition, container or extra newline can change which
  // destinations exist later in the document. Recheck both flanks, too.
  const owner=active;
  const stable=owner?.block?.kind==='paragraph'&&!state.raw&&owner.field?.value===text&&
    /^(?:[\p{L}\p{N}]|!?\[)/u.test(text)&&!/[\r\n]/.test(text)&&!text.includes(']:')&&
    text===source.slice(owner.start,owner.end)&&
    (!owner.start||owner.start>=2&&source.startsWith('\n\n',owner.start-2))&&
    (owner.end===source.length||source.startsWith('\n\n',owner.end));
  const prior=stable&&owner.pictureCatalog;
  if(prior&&prior.head.length===owner.start&&prior.tail.length===source.length-owner.end&&
      source.startsWith(prior.head)&&source.endsWith(prior.tail))return prior.catalog.select(text);
  const catalog=referenceDefinitions();
  catalog.collect(source);
  if(stable)owner.pictureCatalog={head:source.slice(0,owner.start),tail:source.slice(owner.end),catalog};
  return catalog.select(text);
}
