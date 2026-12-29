import assert from 'node:assert/strict';
import {checkChart} from './helpers/chart.mjs';
const source=[
  'requirementDiagram','direction LR','performanceRequirement "低延迟" {','id: R-01',
  'text: 在大文档打开后优先排版首屏并允许用户立即开始修改正文内容','risk: High','verifyMethod: Test','}',
  'element 集成测试 {','type: "测试用例"','docRef: cases/001.md','}','"低延迟" <- verifies - 集成测试'
].join('\n');
await checkChart('requirement',{
  source,invalid:source.replace('High','unknown'),message:/第 6 行.*风险/,
  corrected:source.replace('cases/001.md',"<image href='https://example.org/'>"),needle:'<image'
},async chart=>{
  assert.equal(await chart.locator('.requirement-node').count(),2);
  assert.equal(await chart.locator('.diagram-caption').textContent(),'«verifies»');
  const req=chart.locator('.requirement-node').first();
  assert.equal(await req.locator('text').first().textContent(),'«performanceRequirement»');
  for(const token of ['performanceRequirement','低延迟','R-01','修改正文内容','Test']){
    assert.ok((await req.textContent()).includes(token));
  }
  const ok=await chart.evaluate(svg=>{
    const [requirement,test]=[...svg.querySelectorAll('.requirement-node rect')].map(e=>e.getBBox());
    const path=svg.querySelector('.diagram-edge');
    const start=path.getPointAtLength(0);
    const head=svg.querySelector('.diagram-arrow').getBBox();
    return Math.abs(test.x+test.width-start.x)<1&&Math.abs(head.x+head.width-requirement.x)<1&&test.x<requirement.x;
  });
  assert.ok(ok);
});
console.log('Typed requirements, risk and verification fields, relationship direction and offline document references OK');
