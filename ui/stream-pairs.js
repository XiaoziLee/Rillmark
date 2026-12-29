// The existing Rust pair action determines the matching closer. Its rules
// for nonempty selections do not depend on the contents, so a one-character
// sample suffices even when most of the original range is still on disk.
function streamPair(key,outer){
  if(key.length!==1||!enabledPair(key,true))return;
  const pair=call({op:'edit',action:'pair',text:key,start:0,end:1,value:key});
  return {left:(outer?.left||'')+pair.text.slice(0,pair.start),
    right:pair.text.slice(pair.end)+(outer?.right||'')};
}

// Keep every original byte, including mixed newlines inside the selection.
// Insert from right to left so offsets remain valid even on a single page.
function streamPairPlan(pages,span,{left,right},length){
  const changed=new Map();
  for(const [point,value] of [[span.end,right],[span.start,left]]){
    const page=changed.get(point.page)??pages[point.page-span.start.page];
    const {pages:[next]}=call({op:'streamEdit',pages:[page],start:point.offset,end:point.offset,value});
    if(next?.page!==point.page)throw Error('无法在原选区插入配对符');
    if(new TextEncoder().encode(next.text).length>1048576)throw Error('单段超过 1 MiB，请缩小范围');
    changed.set(point.page,next);
  }
  // Keep seam points on the two changed pages. Moving an offset at EOF
  // onto the next unmodified page would lose the live-save history anchor.
  const start=span.start.offset+left.length;
  const from={page:span.start.page,offset:start};
  const to={page:span.end.page,offset:span.end.offset+(span.start.page===span.end.page?left.length:0)};
  return {pages:[...changed.values()].reverse(),start,end:start+length,from,to};
}
