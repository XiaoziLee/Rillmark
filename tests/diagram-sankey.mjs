import assert from 'node:assert/strict';
import {checkChart} from './helpers/chart.mjs';
const source=[
  'sankey-beta','"来水, 甲",储水池,2','来自上游的第二条支流水量,储水池,6',
  '储水池,农田,5','储水池,城市,3','"来水, 甲",城市,2'
].join('\n');
await checkChart('sankey',{
  source,invalid:source+'\n农田,储水池,1',message:/回环/,
  corrected:source.replace('农田',"<image href='https://example.org/'>"),needle:'<image'
},async chart=>{
  const {nodes,links}=await chart.evaluate(svg=>{
    const nodes=[...svg.querySelectorAll('.sankey-node rect')].map(e=>{
      const {x,y,width,height}=e.getBBox();
      return {x,y,width,height};
    });
    const links=[...svg.querySelectorAll('.sankey-link')].map(path=>{
      const start=path.getPointAtLength(0);
      const [x,thickness]=path.getAttribute('d').match(/H(\d+)v([\d.]+)/).slice(1).map(Number);
      return {start:start.x,x,thickness,text:path.textContent};
    });
    return {nodes,links};
  });
  assert.equal(nodes.length,5);
  assert.equal(links.length,5);
  const scale=nodes[1].height/8;
  for(const [idx,[from,to,amount]] of [[0,1,2],[2,1,6],[1,3,5],[1,4,3],[0,4,2]].entries()){
    const {x,start,thickness}=links[idx];
    assert.equal(start,nodes[from].x+nodes[from].width);
    assert.equal(x,nodes[to].x);
    assert.ok(Math.abs(thickness-amount*scale)<.001);
  }
  assert.match(links[0].text,/来水, 甲 → 储水池/);
  assert.equal(await chart.locator('.sankey-link').last().evaluate(path=>{
    const rect=document.querySelectorAll('.sankey-node rect')[1].getBBox();
    return Array.from({length:40},(_,i)=>new DOMPoint(rect.x+8,rect.y+rect.height*i/40))
      .every(point=>!path.isPointInFill(point));
  }),true);
});
console.log('Sankey quoted flows, directed endpoints, proportional widths, pass-through lanes and recovery OK');
