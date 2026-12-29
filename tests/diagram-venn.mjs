import assert from 'node:assert/strict';
import {checkChart} from './helpers/chart.mjs';
const source=[
  'venn-beta','title "选题条件"','set A["具有科普传播和教学参考价值"]','  text A1["有价值"]',
  'set B["有趣"]','set "C 组"["可演示"]','union A,B["甲乙"]','union A,"C 组"["甲丙"]',
  'union B,"C 组"["乙丙"]','union A,B,"C 组"["立项"]'
].join('\n');
await checkChart('venn',{
  source,invalid:source.replace('union A,B[','union A,D['),message:/第 7 行.*声明/,
  corrected:source.replace('有价值',"<image href='https://example.org/'>"),needle:'<image'
},async chart=>{
  const memberships=await chart.evaluate(svg=>{
    const circles=[...svg.querySelectorAll('circle.venn-set')];
    return [...svg.querySelectorAll('.venn-label,.venn-overlap')].map(group=>{
      const {x,y,width,height}=group.getBBox();
      const mask=(a,b)=>circles.reduce((m,c,i)=>m+(c.isPointInFill(new DOMPoint(a,b))?1<<i:0),0);
      return [mask(x,y),mask(x+width,y),mask(x,y+height),mask(x+width,y+height),mask(x+width/2,y+height/2)];
    });
  });
  assert.deepEqual(memberships,[1,2,4,3,5,6,7].map(mask=>Array(5).fill(mask)));
});
console.log('Venn weighted geometry, three sets, all seven label regions, escaped text and recovery OK');
