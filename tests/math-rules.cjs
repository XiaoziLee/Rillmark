const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {runInNewContext}=require('node:vm');
const {macRuleWidth,sourceMathHTML}=runInNewContext(
  readFileSync('ui/math-rules.js','utf8')+'\n;({macRuleWidth,sourceMathHTML})',{desktop:false});

test('a WebKit fraction gets at least one physical pixel only below the TeX rule size',()=>{
  assert.equal(macRuleWidth(19.08,1),'1px');
  assert.equal(macRuleWidth(19.08,2),'');
  assert.equal(macRuleWidth(25,1),'');
  assert.equal(macRuleWidth(50,1),'');
  assert.equal(macRuleWidth(12,2),'0.5px');
  assert.equal(macRuleWidth(12.5,2),'');
  assert.equal(macRuleWidth(0,1),'');
  assert.equal(macRuleWidth(NaN,1),'');
  for(const ratio of [1,1.25,1.5,1.75,2,3]){
    const width=parseFloat(macRuleWidth(8,ratio));
    assert.ok(width*ratio>=1&&width<1/ratio+1/64);
  }
});

test('comparison removes only generated strokes and keeps explicit zero rules and changed operands',()=>{
  const clean='<math><mfrac displaystyle="true"><mfrac><mi>x</mi><mi>n</mi></mfrac><mfrac linethickness="0"></mfrac></mfrac></math>';
  const marked=clean.replace('"true"','"true" data-rm-rule="" linethickness="1px"')
    .replace('<mfrac>','<mfrac data-rm-rule="" linethickness="0.5px">');
  assert.equal(sourceMathHTML({outerHTML:marked}),clean);
  assert.notEqual(sourceMathHTML({outerHTML:marked.replace('>x<','>y<')}),clean);
  assert.equal(sourceMathHTML(),undefined);
  assert.equal(sourceMathHTML({outerHTML:clean}),clean);
});
