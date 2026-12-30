import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// pdfTeX 10pt, amsmath and amssymb. Recreate the reference boxes with
// python3 tests/bench/verify-fractions.py. The last two numbers measure
// the separate distances above and below the surrounding text baseline.
const rows=[
  ["\\frac{\\sin(2x+1)}{x}",37.14459,10.09998,3.44841],
  ["\\frac{1}{\\cos(3t-1)}",36.60292,8.44843,5.19841],
  ["\\frac{\\tan(x+y+z)}{x}",45.40485,10.09998,3.44841],
  ["\\frac{1}{\\sin(-x)}",29.28343,8.44843,5.19841],
  ["\\frac{\\cos(-2t)}{x}",32.61679,10.09998,3.44841],
  ["\\frac{1}{\\exp(-x)}",31.60844,8.44843,5.19841],
  ["\\frac{\\exp(-kt)}{x}",34.51472,10.09998,3.44841],
  ["\\frac{1}{\\ln(1+2x)}",33.97652,8.44843,5.19841],
  ["\\frac{\\log_2(2n+1)}{x}",41.95114,10.21107,3.44841],
  ["\\frac{1}{\\sin(\\omega t+\\phi)}",37.7557,8.44843,5.19841],
  ["\\frac{\\cos(\\theta-2\\phi)}{x}",38.42856,10.09998,3.44841],
  ["\\frac{1}{\\cos^2(2x-1)}",42.01964,8.44843,5.19841],
  ["\\frac{\\exp(ax+b)}{x}",39.35165,10.09998,3.44841],
  ["\\frac{1}{\\sin(ax^2+bx+c)}",55.17686,8.44843,5.19841],
  ["\\frac{\\cos(x^2+y^2+z^2)}{x}",56.29529,11.08998,3.44841],
  ["\\frac{1}{\\arctan(xy-z)}",50.04375,8.44843,5.19841],
  ["\\frac{\\sinh(-t)}{x}",32.18623,10.09998,3.44841],
  ["\\frac{1}{\\cosh(2xt)}",35.31819,8.44843,5.19841],
  ["\\frac{\\sin(x_1+x_2+x_3)}{x}",56.0892,10.09998,3.44841],
  ["\\frac{1}{\\sin(x+2y)}",37.46521,8.44843,5.19841],
  ["\\frac{\\sin(2xy)}{x}",31.3263,10.09998,3.44841],
  ["\\frac{1}{\\cos(\\pi x+\\theta)}",38.9852,8.44843,5.19841],
  ["\\frac{\\ln(1-2x+x^2)}{x}",48.6641,11.08998,3.44841],
  ["\\frac{1}{\\sin(-\\theta)}",28.77298,8.44843,5.19841],
  ["\\frac{\\tan(2\\theta+\\phi)}{x}",39.13551,10.09998,3.44841],
  ["\\frac{1}{\\cos(2\\pi t)}",31.29425,8.44843,5.19841],
  ["\\frac{\\ln(x^2+2x+1)}{x}",48.553,11.08998,3.44841],
  ["\\frac{1}{\\exp(-x^2)}",35.51128,8.44843,5.19841],
  ["\\frac{\\arcsin(-x)}{x}",39.95015,10.09998,3.44841],
  ["\\frac{1}{\\exp(-\\alpha t)}",35.29332,8.44843,5.19841],
  ["\\frac{\\log(1+xy)}{x}",37.96033,10.09998,3.44841],
  ["\\frac{1}{\\cos(x-y+z)}",44.69789,8.44843,5.19841]
];
await test(async(p,k,f,q)=>{
  const peak=[0,0,0],failures=new Map();
  await mixedMath(p,q,rows,(actual,ref)=>{
    for(const [i,key] of ['width','above','below'].entries()){
      const diff=Math.abs(actual[key]-ref[key]);
      peak[i]=Math.max(peak[i],diff);
      if(diff>.08)failures.set(ref.tex,[key,actual[key],ref[key]]);
    }
  });
  if(process.env.RILLMARK_MATH_METRICS)console.log('Maximum errors in pt',peak,'failed formulas',failures.size);
  assert.equal(failures.size,0,JSON.stringify([...failures]));
});
console.log('Compound function arguments in numerator and denominator match pdfTeX');
