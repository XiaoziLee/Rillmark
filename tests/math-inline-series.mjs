import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// TeX Live 2026, article 10pt with amsmath. Read \the\wd0, \the\ht0,
// \the\dp0 of \setbox0=\hbox{$\textstyle\sum_{i=1}^n$} etc. For the
// separate script positions enable \tracingoutput=1, \showboxdepth=100
// and \showboxbreadth=9999 when typesetting a line containing the sum.
const rows=[
  ["\\sum_{i=1}^n",24.00992,8.04175,3.00005],
  ["\\sum_{k=1}^N",25.6008,9.8112,3.00005],
  ["\\sum_{j=0}^\\infty",24.8942,8.04175,4.36115],
  ["\\prod_{j=1}^N",23.78308,9.8112,4.36115],
  ["\\sum_{i=0}^m",24.00992,8.04175,3.00005],
  ["\\sum_{j=0}^n",24.8942,8.04175,4.36115],
  ["\\sum_{r=1}^n",25.10889,8.04175,3.00005],
  ["\\sum_{k=1}^\\infty",25.6008,8.04175,3.00005],
  ["\\sum_{i=1}^N",24.00992,9.8112,3.00005],
  ["\\sum_{i=1}^5",24.00992,9.53897,3.00005],
  ["\\prod_{i=1}^5",22.8988,9.53897,3.00005],
  ["\\sum_{k=0}^{\\infty}a_k",37.47348,8.04175,3.00005],
  ["\\prod_{k=1}^n k",31.67715,8.04175,3.00005],
  ["\\sum_{i=1}^n i^2",33.6078,8.14003,3.00005],
  ["\\sum_{i=1}^{n} \\frac{1}{i}",32.06267,8.44843,3.44841],
  ["\\sum_{i=1}^n x_i",34.7211,8.04175,3.00005],
  ["\\prod_{i=1}^n x_i",33.60999,8.04175,3.00005],
  ["\\sum_{i=1}^n i",29.12167,8.04175,3.00005]
];

await test(async(p,k,f,q)=>{
  const peaks=[0,0,0,0,0,0,0];
  await mixedMath(p,q,rows,(actual,ref,message)=>{
    const single=rows.findIndex(r=>r[0]===ref.tex)<11;
    // A final bare k retains its native advance without .31pt of
    // italic correction. Its indexed counterpart has optical spacing.
    const tolerance=single ? .025 : ref.tex.endsWith(' k') ? .35 : .12;
    assert.ok(Math.abs(actual.width-ref.width)<tolerance,message);
    if(process.env.RILLMARK_ENGINE!=='firefox'){
      assert.ok(Math.abs(actual.above-ref.above)<.2,message);
      assert.ok(Math.abs(actual.below-ref.below)<.1,message);
    }
    assert.ok(Math.abs(actual.before-actual.line)<1&&Math.abs(actual.after-actual.line)<1,message);
  });
  const limits=await q('#paper .rm-inline-series').evaluateAll(async boxes=>{
    const rect=n=>n.getBoundingClientRect();
    const mark=n=>n.appendChild(document.createElementNS(n.namespaceURI,'mspace'));
    const result=[];
    for(const px of [16,24,32,48]){
      for(const box of boxes)box.closest('math').style.fontSize=px+'px';
      rect(boxes[0]);await document.fonts.ready;
      result.push(boxes.map(box=>{
        const [sign,lower,upper]=box.firstElementChild.children;
        const a=mark(box),b=mark(lower),c=mark(upper),x=rect(sign).left,y=rect(a).top;
        const params=[rect(lower).left-x,rect(upper).left-x,rect(b).top-y,y-rect(c).top,
          y-rect(box).top,rect(box).bottom-y,rect(box).width,
          rect(lower.querySelector("mn")).left-rect(lower).left].map(n=>n*10/px);
        a.remove();b.remove();c.remove();
        return params;
      }));
    }
    return result;
  });
  for(const group of limits){
    assert.equal(group.length,rows.length);
    for(const [i,params] of group.entries()){
      const [tex,w,h,d]=rows[i],advance=tex.startsWith('\\prod')?9.44447:10.55559;
      const expected=[advance,advance,3.00005,5.02786];
      if(i<11)expected.push(h,d,w,w-advance-3.98613-.5);
      expected.forEach((v,j)=>{
        const error=Math.abs(v-params[j]);
        peaks[j]=Math.max(peaks[j]||0,error);
        assert.ok(error<.035,JSON.stringify({tex,expected,params}));
      });
    }
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log('Series limit errors',peaks);
});
console.log('Inline sums and products retain TeX side limits and one thin gap before a term in prose and standalone HTML');
