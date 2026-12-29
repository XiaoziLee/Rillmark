import assert from 'node:assert/strict';
import {checkChart} from './helpers/chart.mjs';
for(const dir of ['',' TB:',' BT:']){
  const source=[
    'gitGraph'+dir,'commit id:"开始"','branch 新功能','commit id:"改进代码块的语法着色与渲染" type: HIGHLIGHT',
    'checkout main','commit id:"回退" type: REVERSE','merge 新功能 id:"合并" tag: "发布 1.0"',
    'branch docs','commit id: "说明"'
  ].join('\n');
  await checkChart('git',{
    source,invalid:source.replace('merge 新功能','merge 草稿'),message:/第 7 行.*分支/,
    corrected:source.replace('说明',"<image href='https://example.org/'>"),needle:'<image'
  },async chart=>{
    assert.deepEqual(await chart.locator('.git-branch text').allTextContents(),['main','新功能','docs']);
    assert.equal(await chart.locator('.git-merge').count(),1);
    assert.equal(await chart.locator('.git-tag text').textContent(),'发布 1.0');
    const links=await chart.evaluate(svg=>{
      const centers=[...svg.querySelectorAll('.git-commit')].map(g=>{
        const b=g.firstElementChild.getBBox();
        return [b.x+b.width/2,b.y+b.height/2];
      });
      const edges=[...svg.querySelectorAll('.git-parent')].map(path=>{
        const index=p=>centers.findIndex(([x,y])=>Math.abs(p.x-x)<0.5&&Math.abs(p.y-y)<0.5);
        return [index(path.getPointAtLength(0)),index(path.getPointAtLength(path.getTotalLength()))];
      });
      return {edges,centers};
    });
    assert.deepEqual(links.edges,[[0,1],[0,2],[2,3],[1,3],[3,4]]);
    const axis=dir?1:0;
    const positions=links.centers.map(p=>p[axis]);
    assert.ok(positions.slice(1).every((n,i)=>dir===' BT:'?n<positions[i]:n>positions[i]));
    const lanes=links.centers.map(p=>p[1-axis]);
    assert.equal(lanes[0],lanes[2]);
    assert.equal(lanes[0],lanes[3]);
    assert.notEqual(lanes[0],lanes[1]);
  });
}
console.log('Git branch lanes, two-parent merge, directional order, tags and error recovery OK');
