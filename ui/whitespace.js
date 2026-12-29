// Project ordinary prose after Markdown parsing. The source, math,
// attributes, code blocks and layout newlines stay untouched.
function projectSpaces(container,exporting=false){
  const walk=document.createTreeWalker(container,NodeFilter.SHOW_TEXT);
  const nodes=[];
  while(walk.nextNode()){
    const node=walk.currentNode;
    if(!node.data.includes('  ')||node.parentElement?.closest('pre,code,svg,math,kbd,button,.doc-toc,.markdown-comment,.markdown-alert-title'))continue;
    nodes.push(node);
  }
  for(const node of nodes){
    if(exporting){
      // Plain exported HTML has no stylesheet. Paired non-breaking and
      // breakable spaces preserve the width even with styles disabled.
      node.data=node.data.replace(/  +/g,run=>'\u00a0 '.repeat(run.length>>1)+(run.length%2?'\u00a0':''));
    }else{
      // Keep raw text nodes identical so mouse and selection offsets
      // still map to Markdown. Exclude generated newlines after <br>.
      const parts=node.data.split(/(\n+)/);
      const fragment=document.createDocumentFragment();
      for(const part of parts){
        if(part.includes('  ')){
          const span=document.createElement('span');
          span.className='literal-spacing';span.textContent=part;
          fragment.append(span);
        }else if(part)fragment.append(part);
      }
      node.replaceWith(fragment);
    }
  }
}
function exportSyntax(){
  return {...syntaxFeatures,foldBreaks:!!syntaxFeatures.exportFoldBreaks,
    preserveSpaces:!!syntaxFeatures.exportPreserveSpaces};
}
hooks.mount.push((node,b)=>{
  if(b.kind!=='export'&&syntaxFeatures.preserveSpaces&&b.html?.includes('  '))projectSpaces(node);
});
