import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// TeX Live 2026, article 10pt with amsmath. Read \the\wd0, \the\ht0,
// \the\dp0 of \setbox0=\hbox{$\textstyle\int_0^1$} etc. For the
// separate script positions enable \tracingoutput=1, \showboxdepth=100
// and \showboxbreadth=9999 when typesetting a line containing the integral.
const rows=[
  ["\\int_0^1",11.1528,10.09451,3.5556],
  ["\\int_0^2",11.1528,10.09451,3.5556],
  ["\\int_1^9",11.1528,10.09451,3.5556],
  ["\\int_a^b",10.68333,10.4445,3.5556],
  ["\\int_A^B",13.54967,10.36674,3.5556],
  ["\\int_{x}^{y}",11.47342,8.59729,3.5556],
  ["\\int_0^\\infty",15.13892,8.59729,3.5556],
  ["\\int_{-\\infty}^\\infty",19.44449,8.59729,4.38895],
  ["\\int_{-\\infty}^0",19.44449,10.09451,4.38895],
  ["\\int_0^\\pi",12.09415,8.59729,3.5556],
  ["\\int_0^t",10.18752,9.88896,3.5556],
  ["\\int_{-1}^1",15.45837,10.09451,4.38895],
  ["\\int_{-a}^a",15.80989,8.59729,4.38895],
  ["\\int_{\\alpha}^\\beta",12.0608,10.4445,3.5556],
  ["\\int_a^b f(x)\\,dx",44.40205,10.4445,3.5556],
  ["\\int_0^1 x^2\\,dx",35.60759,10.09451,3.5556],
  ["\\int_0^1 x\\,dx",31.12146,10.09451,3.5556],
  ["\\int_0^1 \\frac{1}{x}\\,dx",32.34091,10.09451,3.5556],
  ["\\int_{-\\infty}^\\infty x^2\\,dx",43.89928,8.59729,4.38895],
  ["\\int_{-\\infty}^{+\\infty}",21.27783,9.91675,4.38895],
  ["\\int_{-a}^{+a}",17.64323,9.91675,4.38895],
  ["\\int_{j}^{N}",14.2514,10.36674,4.9167],
  ["\\int_{y}^x",11.7014,8.59729,4.9167],
  ["\\int_{-\\pi}^\\pi",16.39972,8.59729,4.38895],
  ["\\int_{\\pi}^\\omega",12.4556,8.59729,3.5556]
];

await test(async(p,k,f,q)=>{
  const standalone=i=>i<14||i>18;
  const peak=Array(7).fill(0);
  await mixedMath(p,q,rows,(actual,ref,message)=>{
    const i=rows.findIndex(([s])=>s===ref.tex);
    const tolerance=standalone(i) ? .025 : ref.tex.includes('\\frac') ? .2 : .12;
    assert.ok(Math.abs(actual.width-ref.width)<tolerance,message);
    if(process.env.RILLMARK_ENGINE!=='firefox'){
      assert.ok(Math.abs(actual.above-ref.above)<.025,message);
      assert.ok(Math.abs(actual.below-ref.below)<.025,message);
    }
    assert.ok(Math.abs(actual.before-actual.line)<1&&Math.abs(actual.after-actual.line)<1,message);
  });
  const limits=await q('#paper .rm-inline-integral').evaluateAll(async boxes=>{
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
          y-rect(box).top,rect(box).bottom-y,rect(box).width].map(n=>n*10/px);
        a.remove();b.remove();c.remove();
        return params;
      }));
    }
    return result;
  });
  for(const group of limits){
    assert.equal(group.length,rows.length);
    for(const [i,measured] of group.entries()){
      const [tex,width,h,d]=rows[i];
      // The limits begin 1.94444pt apart horizontally. In particular the
      // negative sign of −∞ belongs to the lower limit, not to the operand.
      const expected=[4.72223,6.66667,3.5556,5.5834];
      if(standalone(i))expected.push(h,d,width);
      expected.forEach((v,j)=>{
        const error=Math.abs(measured[j]-v);
        peak[j]=Math.max(peak[j],error);
        assert.ok(error<.035,JSON.stringify({tex,expected,measured}));
      });
    }
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log('Integral bound errors',peak);
});
console.log('Text-style signed integral limits retain their distinct offsets, optical advances and thin spacing in prose and HTML');
