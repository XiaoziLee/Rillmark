import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import {fenceInk} from './helpers/fence-ink.mjs';

// TeX Live 2026, article 10pt with amsmath. The same single atom is
// enclosed on its own and after three different large operators.
const rows=[
  ["\\left(x\\right)",13.49307,7.5,2.5],
  ["\\sum_{i=1}^n\\left(x\\right)",39.16962,8.04175,3.00005],
  ["2\\prod_{k=1}^n\\left(x\\right)",46.31602,8.04175,3.00005],
  ["\\int_0^1\\left(x\\right)",26.3125,10.09451,3.5556],
  ["\\left[\\infty\\right]",15.55559,7.5,2.5],
  ["\\sum_{i=1}^n\\left[\\infty\\right]",41.23213,8.04175,3.00005],
  ["2\\prod_{k=1}^n\\left[\\infty\\right]",48.37854,8.04175,3.00005],
  ["\\int_0^1\\left[\\infty\\right]",28.37502,10.09451,3.5556],
  ["\\left\\{-1\\right\\}",22.77785,7.5,2.5],
  ["\\sum_{i=1}^n\\left\\{-1\\right\\}",48.45439,8.04175,3.00005],
  ["2\\prod_{k=1}^n\\left\\{-1\\right\\}",55.6008,8.04175,3.00005],
  ["\\int_0^1\\left\\{-1\\right\\}",35.59727,10.09451,3.5556],
  ["\\left\\langle a\\right\\rangle",13.06369,7.5,2.5],
  ["\\sum_{i=1}^n\\left\\langle a\\right\\rangle",38.74023,8.04175,3.00005],
  ["2\\prod_{k=1}^n\\left\\langle a\\right\\rangle",45.88664,8.04175,3.00005],
  ["\\int_0^1\\left\\langle a\\right\\rangle",25.88312,10.09451,3.5556],
  ["\\left|x\\right|",11.27084,7.5,2.5],
  ["\\sum_{i=1}^n\\left|x\\right|",36.94739,8.04175,3.00005],
  ["2\\prod_{k=1}^n\\left|x\\right|",44.0938,8.04175,3.00005],
  ["\\int_0^1\\left|x\\right|",24.09027,10.09451,3.5556],
  ["\\left\\lVert x\\right\\rVert",15.7153,7.5,2.5],
  ["\\sum_{i=1}^n\\left\\lVert x\\right\\rVert",41.39185,8.04175,3.00005],
  ["2\\prod_{k=1}^n\\left\\lVert x\\right\\rVert",48.53825,8.04175,3.00005],
  ["\\int_0^1\\left\\lVert x\\right\\rVert",28.53473,10.09451,3.5556],
  ["\\left(-\\infty\\right)",25.55562,7.5,2.5],
  ["\\sum_{i=1}^n\\left(-\\infty\\right)",51.23216,8.04175,3.00005],
  ["2\\prod_{k=1}^n\\left(-\\infty\\right)",58.37857,8.04175,3.00005],
  ["\\int_0^1\\left(-\\infty\\right)",38.37505,10.09451,3.5556],
  ["\\left(+a\\right)",20.84149,7.5,2.5],
  ["\\sum_{i=1}^n\\left(+a\\right)",46.51804,8.04175,3.00005],
  ["2\\prod_{k=1}^n\\left(+a\\right)",53.66444,8.04175,3.00005],
  ["\\int_0^1\\left(+a\\right)",33.66092,10.09451,3.5556]
];

await test(async(p,k,f,q)=>{
  const widths=[];
  await mixedMath(p,q,rows,(a,ref,why)=>{
    widths.push(Math.abs(a.width-ref.width));
    assert.ok(widths.at(-1)<.06,why);
    if(process.env.RILLMARK_ENGINE!=='firefox'){
      assert.ok(Math.abs(a.above-ref.above)<.05,why);
      assert.ok(Math.abs(a.below-ref.below)<.05,why);
    }
    assert.ok(Math.abs(a.before-a.line)<1&&Math.abs(a.after-a.line)<1,why);
  });
  // Check the visible sign at 60px for each operand. The preceding
  // sum, product or integral must not change the sign's advance.
  const standalone=rows.filter(([tex])=>tex.startsWith('\\left'));
  const select=sel=>q(sel==='#paper math'?'#paper math:has(> mrow:only-child)':sel);
  const ink=await fenceInk(select,'natural-fences',60,240);
  assert.equal(ink.length,standalone.length);
  const tips=[];
  for(const [i,v] of ink.entries()){
    const [tex,width]=standalone[i],why=JSON.stringify({tex,v});
    assert.equal(v.bars.length,tex.includes('\\lVert')?4:2,why);
    assert.ok(Math.abs(v.bars[0][0]+v.bars.at(-1)[1]-width)<.25,why);
    for(const [left,right,h,d] of v.bars){
      tips.push(Math.abs(h-7.5),Math.abs(d-2.5));
      assert.ok(tips.at(-2)<.2&&tips.at(-1)<.2,why);
      assert.ok(left>0&&right<width,why);
    }
  }
  const wraps=await q('#paper math > :is(.rm-text-pair,.rm-text-bars)').evaluateAll(terms=>terms.map(m=>
    10*m.getBoundingClientRect().width/parseFloat(getComputedStyle(m).fontSize)));
  assert.equal(wraps.length,rows.length);
  for(const [i,width] of wraps.entries())assert.ok(Math.abs(width-standalone[Math.floor(i/4)][1])<.05,rows[i][0]);
  if(process.env.RILLMARK_MATH_METRICS)console.log('Natural fence width and tip errors (pt)',Math.max(...widths),Math.max(...tips));
});
console.log('A sole ordinary operand keeps its natural sign size next to large operators');
