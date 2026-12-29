import assert from 'node:assert/strict';
import {checkChart} from './helpers/chart.mjs';

const source=[
  'mindmap','  root((写作计划))','    a[第一章]','      准备资料','      访谈',
  '    b(第二章)','      为每一份引用资料保留原始记录并复核页码',
  '    c{{附录}}','      访谈','      术语表'
].join('\n');
await checkChart('mindmap',{
  source,invalid:source+'\n  并列根',message:/第 11 行.*根节点/,
  corrected:source.replace('术语表','<image href="https://example.org/">'),needle:'<image'
},async chart=>{
  assert.equal(await chart.locator('.mind-node').count(),9);
  assert.equal(await chart.locator('.mind-link').count(),8);
  const result=await chart.evaluate(svg=>{
    const nodes=[...svg.querySelectorAll('.mind-node')].map(n=>n.getBBox());
    const root=nodes[0];
    const links=[...svg.querySelectorAll('.mind-link')].map(path=>{
      function nodeAt(length){
        const p=path.getPointAtLength(length);
        return nodes.findIndex(b=>Math.min(Math.abs(p.x-b.x),Math.abs(p.x-b.x-b.width))<2&&
          Math.abs(p.y-b.y-b.height/2)<2);
      }
      return [nodeAt(0),nodeAt(path.getTotalLength())];
    });
    return {
      links,left:nodes.some(n=>n.x<root.x),right:nodes.some(n=>n.x>root.x),
      overlap:nodes.some((a,i)=>nodes.slice(i+1).some(b=>
        a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y))
    };
  });
  assert.deepEqual(result,{links:[[0,1],[1,2],[1,3],[0,4],[4,5],[0,6],[6,7],[6,8]],left:true,right:true,overlap:false});
});
console.log('Mindmap indentation, duplicate labels, long CJK branches, safe edits and SVG export OK');
