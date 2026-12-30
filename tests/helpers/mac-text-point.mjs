import assert from 'node:assert/strict';

// Measure in the current rendered DOM after each change of editing block.
export async function macTextPoint(p,word,index){
  const point=await p.evaluate(({word,index})=>{
    const it=document.createTreeWalker(paper,NodeFilter.SHOW_TEXT),r=document.createRange();
    while(it.nextNode()){
      const n=it.currentNode,pos=n.data.indexOf(word);
      if(pos<0||n.parentElement.closest('textarea'))continue;
      r.setStart(n,pos+index);r.collapse(true);
      const box=r.getBoundingClientRect();
      return [box.left,box.top+box.height/2];
    }
  },{word,index});
  assert.ok(point,word);return point;
}
