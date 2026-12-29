// Keep shaping (ZWJ, flags, VS16, skin tones) in the platform font. Only
// desaturate complete grapheme runs, leaving links, images and syntax alone.
const monoEmoji=(()=>{
  const starts=/[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u;
  const segmenter=typeof Intl.Segmenter==='function'&&new Intl.Segmenter(undefined,{granularity:'grapheme'});
  function project(root){
    if(!syntaxFeatures.monoEmoji||!segmenter||state.raw)return;
    const walk=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
    const nodes=[];
    while(walk.nextNode()){
      const node=walk.currentNode;
      if(starts.test(node.data)&&!node.parentElement.closest(
        'code,pre,math,svg,textarea,input,button,select,.emoji-gray,.inline-sheet,.source,.image-missing'))nodes.push(node);
    }
    for(const node of nodes){
      const text=node.data,parts=document.createDocumentFragment();
      let at=0,end=0;
      function append(){
        if(end<=at)return;
        const span=document.createElement('span');
        span.className='emoji-gray';span.textContent=text.slice(at,end);
        parts.append(span);at=end;
      }
      for(const {segment,index} of segmenter.segment(text)){
        if(!starts.test(segment))continue;
        if(index!==end){append();parts.append(text.slice(at,index));at=index}
        end=index+segment.length;
      }
      append();
      if(at) {parts.append(text.slice(at));node.replaceWith(parts)}
    }
  }
  function refresh(){
    document.documentElement.classList.toggle('mono-emoji',syntaxFeatures.monoEmoji);
    if(syntaxFeatures.monoEmoji)project(paper);
  }
  hooks.mount.push((node,b)=>{
    if(!['code','math','source','metadata'].includes(b.kind))project(node);
  });
  return {project,refresh};
})();
