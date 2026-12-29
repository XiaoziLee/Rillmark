import assert from 'node:assert/strict';
import {checkChart} from './helpers/chart.mjs';

const source=[
  'quadrantChart','title 文稿选题矩阵','x-axis 难 --> 易','y-axis 低 --> 高',
  'quadrant-1 先写','quadrant-2 继续研究','quadrant-3 延后','quadrant-4 候选',
  '组合数学的入门问题与日常生活的对应关系: [0.25, 0.72]','动画: [0.75, 0.72]',
  '访谈: [0.75, 0.25]','阅读: [0.2, 0.32]','边界甲: [1, 1]','边界乙: [0,0]',
  ...Array.from({length:9},(_,i)=>'重合位置'+i+': [0.5,0.5]')
].join('\n');
await checkChart('quadrant',{
  source,invalid:source.replace('[0.75, 0.25]','[1.3, 0.25]'),message:/第 11 行.*0 到 1/,
  corrected:source.replace('阅读','<image href="https://example.org/">'),needle:'<image'
},async chart=>{
  const data=await chart.evaluate(svg=>{
    const areas=[...svg.querySelectorAll('.quadrant-zone rect')].map(r=>r.getBBox());
    const origin=areas[1];
    const norm=(x,y)=>[Math.round((x-origin.x)/origin.width*50),100-Math.round((y-origin.y)/origin.height*50)];
    return {
      positions:[...svg.querySelectorAll('.quadrant-point circle')].map(c=>norm(+c.getAttribute('cx'),+c.getAttribute('cy'))),
      centers:areas.map(r=>norm(r.x+r.width/2,r.y+r.height/2)),
      intersectsAxis:[...svg.querySelectorAll('.quadrant-point text')].some(t=>{
        const b=t.getBBox(),x=origin.x+origin.width,y=origin.y+origin.height;
        return (b.x<x&&b.x+b.width>x)||(b.y<y&&b.y+b.height>y);
      }),
      axisLabels:[...svg.querySelectorAll(':scope > text')].map(t=>t.textContent)
    };
  });
  assert.deepEqual(data.centers,[[75,75],[25,75],[25,25],[75,25]]);
  assert.deepEqual(data.axisLabels,['难','易','低','高']);
  assert.equal(data.intersectsAxis,false);
  assert.deepEqual(data.positions,[[25,72],[75,72],[75,25],[20,32],[100,100],[0,0],...Array(9).fill([50,50])]);
  assert.equal(await chart.locator('.quadrant-key').count(),8);
  const centerColor=await chart.locator('.quadrant-point circle').last().getAttribute('fill');
  assert.ok((await chart.locator('.quadrant-key circle').evaluateAll(cs=>cs.map(c=>c.getAttribute('fill'))))
    .every(fill=>fill===centerColor));
  assert.ok((await chart.locator('.quadrant-key').first().textContent()).includes('[0.5, 0.5]'));
});
console.log('Quadrant location, normalized boundary points, dense labels, offline export and syntax recovery OK');
