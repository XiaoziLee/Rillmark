// Use DOM ranges only for the visible projections of the two endpoints.
// The document model remains the authority when these nodes are recycled.
const streamHighlight=(()=>{
  const key='stream-span',painted=new Set();
  const supports=typeof Highlight==='function'&&!!globalThis.CSS?.highlights;
  function clear(){
    if(supports)CSS.highlights.delete(key);
    for(const el of painted)el.classList.remove('span-selected');
    painted.clear();
  }
  function fragment(b,from,to,selection){
    if(b.literal)return streamLiteral.range(b,from,to);
    const raw=state.text.slice(b.start,b.end),projection=b.kind==='context-pending'||b.kind==='source'?null:emojiProjection(raw,b);
    const boundary=offset=>projection?.display(offset)??offset;
    const left=boundary(from-b.start),right=boundary(to-b.start);
    if(left>=right)return;
    let range;
    for(const {node,from:at,to:end} of sourceRuns(b,raw,projection,true)){
      if(at>=right)break;
      if(end<=left)continue;
      // CSS text highlights do not cover replaced content. Outline only
      // the fully selected pictures, leaving search and glyph probes inert.
      if(selection&&at>=left&&end<=right&&node.matches?.('img[data-path],.image-missing')){
        node.classList.add('span-selected');
        selection.add(node);
      }
      // A source selection may touch just one command inside a formula.
      // Highlight its visible atom, keeping the original clipboard span.
      if(!range){
        range=document.createRange();
        if(node.nodeType===3)range.setStart(node,Math.max(0,left-at));
        else range.setStartBefore(node);
      }
      if(node.nodeType===3)range.setEnd(node,Math.min(node.length,right-at));
      else range.setEndAfter(node);
      if(end>=right)break;
    }
    return range;
  }
  function show(span,store){
    clear();
    if(!span||!store)return;
    const head=store.pieces[0].page;
    const local=p=>store.local(p)??(p.page<head?0:state.text.length);
    const from=local(span.start),to=local(span.end);
    if(from>=to)return;
    const ranges=[];
    for(const b of blocks){
      const left=Math.max(from,b.start),right=Math.min(to,b.end);
      if(left>=right||!b.node?.isConnected)continue;
      const partial=left>b.start||right<b.end;
      const range=partial&&supports&&fragment(b,left,right,painted);
      if(range)ranges.push(range);
      else{
        b.node.classList.add('span-selected');
        painted.add(b.node);
      }
    }
    if(ranges.length)CSS.highlights.set(key,new Highlight(...ranges));
  }
  return {show,clear,fragment};
})();
