// A disclosure is a transient reading preference. Keep its open state across
// repainting the same block without changing the source or the saved export.
const disclosures=new Map();
resetHooks.push(()=>disclosures.clear());
hooks.mount.push((node,block)=>{
  if(block.kind==='export'||!block.html?.includes('class="static-html"'))return;
  const source=state.text.slice(block.start,block.end);
  const base=state.large&&flow.store?flow.store.point(block.start):{page:0,offset:block.start};
  node.querySelectorAll('.static-html details').forEach((item,index)=>{
    const key=[base.page,base.offset,index].join('/');
    const saved=disclosures.get(key);
    if(saved?.source===source)item.open=saved.open;
    const summary=item.querySelector(':scope > summary');
    if(summary){
      summary.title='点击展开或折叠，按住 Alt 点击编辑标签';
      summary.addEventListener('click',e=>{
        if(e.altKey&&!state.readOnly)return;
        e.stopPropagation();
      });
    }
    item.addEventListener('toggle',()=>{
      if(!item.isConnected)return;
      if(source.length<=16384){
        disclosures.delete(key);
        if(disclosures.size>=128)disclosures.delete(disclosures.keys().next().value);
        disclosures.set(key,{open:item.open,source});
      }
      if(state.dense||state.large)flow.remeasure();
    });
  });
});
