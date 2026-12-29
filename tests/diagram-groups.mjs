import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  for(const direction of ['TD','LR','BT','RL']){
    const text=[
      '~~~mermaid','flowchart '+direction,
      'subgraph front [前端入口]','a[输入] --> b[检查]','end',
      'subgraph back [后端服务]','c[接收] --> d[保存]','end',
      'start([开始]) --> a & c','b & d --> result([结束])','~~~'
    ].join('\n');
    await p.evaluate(text=>loadFile({name:'subgraph.md',text}),text);
    assert.equal(await q('.diagram-group').count(),2);
    const report=await q('.diagram-flow').evaluate(svg=>{
      const box=el=>el.getBBox();
      const groups=[...svg.querySelectorAll('.diagram-group')].map(box);
      const cells=[...svg.querySelectorAll('.diagram-node')];
      const inside=(node,b)=>node.x>=b.x&&node.x+node.width<=b.x+b.width&&node.y>=b.y&&node.y+node.height<=b.y+b.height;
      const [a,b]=groups;
      return {
        bounds:groups.every(g=>inside(g,svg.viewBox.baseVal)),
        members:groups.map(g=>cells.filter(node=>inside(box(node),g)).map(node=>node.textContent)),
        titles:[...svg.querySelectorAll('.diagram-group-title')].every((node,i)=>inside(box(node),groups[i])),
        distinct:a.x+a.width<=b.x||b.x+b.width<=a.x||a.y+a.height<=b.y||b.y+b.height<=a.y
      };
    });
    assert.deepEqual(report,{bounds:true,members:[['输入','检查'],['接收','保存']],titles:true,distinct:true},direction);
  }
  await q('.diagram-group-title').first().click();
  await f.fill((await f.inputValue()).replace('前端入口','用户界面'));
  assert.equal(await q('.diagram-group-title').first().textContent(),'用户界面');
  await f.fill('~~~mermaid\ngraph LR\nsubgraph Unfinished\nA --> B\n~~~');
  assert.match(await q('.diagram-error').textContent(),/end/);
});
console.log('Grouped nodes, title bounds, disjoint frames in four directions and live edits OK');
