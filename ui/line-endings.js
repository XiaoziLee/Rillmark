// Textareas expose LF. Only mixed ordinary documents need one code per
// logical break. The first original separator remains the insertion default.
const lineEndings=(()=>{
  let replacement,joining=false,insertAt;
  // When Return or paste also rewrites several markers, the text diff
  // alone cannot distinguish the new separators from the existing ones.
  function insert(at,run){
    const previous=insertAt;
    insertAt=at;
    try{return run()}finally{insertAt=previous}
  }
  // Joining a paragraph can remove a leading gap and strip several
  // continuation markers at once. Surviving breaks belong to the tail.
  function join(run){
    const previous=joining;
    joining=true;
    try{return run()}finally{joining=previous}
  }
  const pack=eol=>eol==='\r\n'?'B':eol;
  function read(source,first){
    if(!first||!source.includes('\r')||!source.includes('\n'))return;
    if(first==='\r\n'&&!/\r(?!\n)|[^\r]\n/.test(source))return;
    // Encode CRLF before dropping text so separated CR and LF stay distinct.
    return source.replace(/[^\r\n]+|\r\n/g,part=>part==='\r\n'?'B':'');
  }
  function count(text,end=text.length){
    let n=0;
    for(let i=text.indexOf('\n');i>=0&&i<end;i=text.indexOf('\n',i+1))n++;
    return n;
  }
  // A regex replacement can move breaks without changing the normalized
  // text. Feed the exact result into the same single history transaction.
  function withOrder(order,run){
    const previous=replacement;
    replacement=order;
    try{return run()}finally{replacement=previous}
  }
  function reordered(){
    return replacement!==undefined&&replacement!==fileInfo.endings;
  }
  function plan(start,cut,add){
    const order=fileInfo.endings;
    if(order===undefined)return;
    if(replacement!==undefined){
      if(!reordered())return;
      let at=0,tail=0;
      const length=Math.min(order.length,replacement.length);
      while(at<length&&order[at]===replacement[at])at++;
      while(tail<length-at&&order.at(-1-tail)===replacement.at(-1-tail))tail++;
      return {at,cut:order.slice(at,order.length-tail),add:replacement.slice(at,replacement.length-tail)};
    }
    const from=count(cut),to=count(add);
    if(from===to)return;
    if(insertAt!=null&&to>from)
      return {at:count(state.text,insertAt),cut:'',add:pack(fileInfo.ending).repeat(to-from)};
    // Keep separators shared by both versions, then splice only the
    // surplus. Never store the whole document's separator map in history.
    const at=count(state.text,start)+(joining&&from>to?0:Math.min(from,to));
    return {at,cut:from>to?order.slice(at,at+from-to):'',
      add:to>from?pack(fileInfo.ending).repeat(to-from):''};
  }
  function apply(edit,backward=false){
    if(!edit)return;
    const {at,cut,add}=edit,order=fileInfo.endings;
    const [prev,next]=backward?[add,cut]:[cut,add];
    fileInfo.endings=order.slice(0,at)+next+order.slice(at+prev.length);
  }
  return {read,plan,apply,withOrder,reordered,insert,get insertAt(){return insertAt},join,get joining(){return joining}};
})();
