// The immutable file, the edit map and the visible window have separate lifetimes.
// A late read may fill its own cache but cannot replace a newer document.
let windowSerial=0;
const windowPending=new Map();
pageReset.push(()=>{
  for(const request of windowPending.values())request.reject(new Error('文档已切换'));
  windowPending.clear();
});
function acceptWindow(data){
  const req=windowPending.get(data.id);
  if(!req)return;
  windowPending.delete(data.id);
  if(data.documentId!==req.documentId||documentId!==req.documentId)req.reject(new Error('文档已切换'));
  else if(data.message||!data.pages)req.reject(new Error(data.message||'无法读取文件'));
  else req.resolve(data.pages);
}
function nativeWindow(first,count,op='readWindow',{patches,cursor,withMath}={}){
  return new Promise((resolve,reject)=>{
    const id=++windowSerial;
    windowPending.set(id,{documentId,resolve,reject});
    try{send(op,{id,first,count,patches,cursor,withMath})}
    catch(err){windowPending.delete(id);reject(err)}
  });
}
// Match the bounded native cursor protocol. Use the local scanner if a
// heavily edited interval would need a large copy of unsaved text.
function scanPatches(first,count){
  const patches=[];
  let units=0;
  for(let page=first;page<first+count;page++){
    const edit=pageEdits.get(page);
    if(!edit)continue;
    units+=edit.original.length+edit.text.length;
    if(patches.length>=16||units>1048576)return;
    patches.push({page,original:edit.original,text:edit.text});
  }
  return patches;
}
function createStreamStore(info,edits=pageEdits,reader=null){
  const cache=new Map(),file=browserFile,total=Math.ceil(info.size/PAGE);
  const read=reader??(desktop?((first,count)=>nativeWindow(first,count)):
    ((first,count,frames)=>readWebPages(file,first,count,frames)));
  function remember(entry){
    cache.delete(entry.page);
    cache.set(entry.page,entry);
    if(cache.size>12)cache.delete(cache.keys().next().value);
  }
  remember({...info});
  async function fetch(first,count,frames){
    if(first<0||count<1||count>16||first+count>total)throw Error('超出文件范围');
    const result=[];
    for(let i=first;i<first+count;){
      if(cache.has(i)){
        const found=cache.get(i++);
        remember(found);result.push(found);
        continue;
      }
      const start=i;
      while(i<first+count&&!cache.has(i))i++;
      const records=await read(start,i-start,frames);
      if(records.length!==i-start||records.some((r,k)=>r.page!==start+k||typeof r.text!=='string'))
        throw Error('读取的文档范围不完整');
      records.forEach(remember);
      result.push(...records);
    }
    return result;
  }
  let pieces=[],text='';
  function bind(records){
    let next=0;
    pieces=records.map(entry=>{
      const {page}=entry,start=next;
      const raw=edits.get(page)?.text??entry.text;
      const plain=pagePlain(raw,page);
      next+=plain.length;
      return {entry,page,start,end:next,raw,plain};
    });
    text=pieces.map(p=>p.plain).join('');
    return text;
  }
  function point(pos){
    const p=pieces.find(p=>pos<p.end)??pieces.at(-1);
    return {page:p.page,offset:Math.max(0,Math.min(pos,p.end)-p.start)};
  }
  function local({page,offset}){
    const p=pieces.find(p=>p.page===page);
    if(!p)return null;
    return Math.min(p.end,p.start+Math.max(0,offset));
  }
  function edit(start,end,value,typing=false,join=false,insertAt){
    const old=text.slice(start,end);
    let prefix=0,suffix=0;
    while(prefix<Math.min(value.length,old.length)&&value[prefix]===old[prefix])prefix++;
    if(/[\udc00-\udfff]/.test(old.charAt(prefix)))prefix--;
    while(suffix<Math.min(value.length,old.length)-prefix&&value.at(-1-suffix)===old.at(-1-suffix))suffix++;
    if(suffix&&/[\udc00-\udfff]/.test(value.charAt(value.length-suffix)))suffix--;
    // Keep the untouched side on its original page, with its raw EOLs.
    let a=start,b=end,insert=value;
    const head=editCommands.spliceStart(start,old,value,prefix,suffix);
    if(head!=null){
      prefix=head;suffix=Math.min(old.length,value.length)-head;
      a=start+head;b=end-suffix;insert=value.slice(head,value.length-suffix);
    }
    const startAt=point(a),endAt=point(b);
    const group=pieces.filter(p=>p.page>=startAt.page&&p.page<=endAt.page);
    const base=group[0].start;
    let row;
    if(insertAt!=null&&insertAt>=a&&insertAt<=b){
      row=0;
      for(let i=a;i<insertAt;i++)if(text[i]==='\n')row++;
    }
    const result=call({op:'streamEdit',start:a-base,end:b-base,value:insert,row,
      action:join?'join':row!=null?'insertBreak':undefined,
      pages:group.map(({page,raw})=>({page,text:raw}))});
    const from=point(start+prefix);
    const changes=result.pages.map(({page,text:after})=>{
      const {entry,raw:before}=group.find(p=>p.page===page);
      const {offset,next,leftCR,rightLF,text:original}=entry;
      return {page,offset,next,leftCR,rightLF,original,before,after};
    });
    restoreEdits(edits,changes,'after');
    bind(pieces.map(p=>p.entry));
    return {changes,from,to:point(start+value.length-suffix),typing,
      added:value.length-prefix-suffix,removed:old.length-prefix-suffix};
  }
  bind([{...info}]);
  return {edit,fetch,bind,point,local,total,get pieces(){return pieces},get text(){return text}};
}
function restoreEdits(edits,changes,side){
  for(const change of changes){
    const {page,offset,next,leftCR,rightLF,original}=change;
    const text=change[side];
    if(text===original)edits.delete(page);
    else edits.set(page,{page,offset,next,leftCR,rightLF,original,text});
  }
}
