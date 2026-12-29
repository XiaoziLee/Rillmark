// A multi-page deletion leaves zero-length placeholders in the original
// page map. Keep their coordinates for undo, but make both surviving sides
// visible together without re-reading a long run of deleted bytes.
const streamWindow=(()=>{
  function blank(page){
    const patch=pageEdits.get(page);
    return patch&&(patch.text===''||!page&&patch.text==='\ufeff');
  }
  function range(center,total){
    let first=Math.max(0,center-1),last=Math.min(total-1,first+2);
    // Following a large deletion the two boundary pages may only contain
    // a few characters. Keep both visible when loading their next neighbour
    // so that the old scroll anchor can be mapped into the new window.
    if(first>0&&blank(first-1))first--;
    if(last+1<total&&blank(last+1))last++;
    while(first>0&&blank(first))first--;
    while(last+1<total&&blank(last))last++;
    return [first,last+1-first];
  }
  // A rewritten page can end with only a few visible characters. The
  // viewport may already reach the next window while its focused field
  // still belongs to the preceding page. Include both selection endpoints.
  function retain([first,count],start,end){
    if(start>=first&&end<first+count)return [first,count];
    const lo=Math.min(first,start),hi=Math.max(first+count-1,end);
    let reads=0;
    for(let i=lo;i<=hi;i++)if(!blank(i)&&++reads>16)return null;
    return [lo,hi-lo+1];
  }
  async function fetch(store,first,count){
    if(!pageEdits.size)return store.fetch(first,count);
    const pages=[];
    let reads=0;
    for(let i=first;i<first+count;){
      if(blank(i)){
        const {original,offset,next,leftCR,rightLF}=pageEdits.get(i);
        pages.push({page:i++,text:original,offset,next,leftCR,rightLF});
      }else{
        const start=i;
        do{i++}while(i<first+count&&!blank(i));
        if((reads+=i-start)>16)throw Error('超出显示范围');
        pages.push(...await store.fetch(start,i-start));
      }
    }
    return pages;
  }
  // Map only the visible caret while a distant history destination loads.
  // Common suffixes keep the caret after a shortened or expanded token.
  function replayOffset(before,after,offset){
    if(before===after)return offset;
    let tail=0;
    while(tail<Math.min(before.length,after.length)&&before.at(-1-tail)===after.at(-1-tail))tail++;
    const at=offset>=before.length-tail?
      after.length-(before.length-offset):Math.min(offset,after.length-tail);
    if(at<=0||at>=after.length)return at;
    return graphemeAt(after,at)?.[0]??at;
  }
  return {range,fetch,retain,replayOffset};
})();
