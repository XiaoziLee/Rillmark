import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// pdfTeX 10pt, amsmath and amssymb. Recreate the reference boxes with
// python3 tests/bench/verify-fractions.py. The last two numbers measure
// the separate distances above and below the surrounding text baseline.
const rows=[
  ["\\frac{\\sin(x)}{x}",23.03342,10.09998,3.44841],
  ["\\frac{1}{\\cos(x)}",23.89453,8.44843,5.19841],
  ["\\frac{\\sin(2x)}{x}",27.01955,10.09998,3.44841],
  ["\\frac{1}{\\cos(2x)}",27.88066,8.44843,5.19841],
  ["\\frac{\\tan(x)}{x}",24.71259,10.09998,3.44841],
  ["\\frac{1}{\\cot(y)}",23.62349,8.44843,5.19841],
  ["\\frac{\\sec(t)}{x}",21.95009,10.09998,3.44841],
  ["\\frac{1}{\\csc(t)}",21.95009,8.44843,5.19841],
  ["\\frac{\\arcsin(x)}{x}",33.70013,10.09998,3.44841],
  ["\\frac{1}{\\arctan(x)}",35.3793,8.44843,5.19841],
  ["\\frac{\\arccos(t)}{x}",33.04736,10.09998,3.44841],
  ["\\frac{1}{\\sin(\\theta)}",22.52296,8.44843,5.19841],
  ["\\frac{\\cos(2\\theta)}{x}",27.37021,10.09998,3.44841],
  ["\\frac{1}{\\tan(\\alpha)}",25.37662,8.44843,5.19841],
  ["\\frac{\\sin(x^2)}{x}",26.93625,11.08998,3.44841],
  ["\\frac{1}{\\sin^2(x)}",26.93625,8.44843,5.3083],
  ["\\frac{\\cos^2(x)}{x}",27.79736,11.08998,3.44841],
  ["\\frac{1}{\\ln(x)}",19.86534,8.44843,5.19841],
  ["\\frac{\\ln(2)}{x}",19.31674,10.09998,3.44841],
  ["\\frac{1}{\\log_2(n)}",27.83997,8.44843,5.30951],
  ["\\frac{\\exp(t)}{x}",23.84454,10.09998,3.44841],
  ["\\frac{1}{\\exp(x+1)}",35.48347,8.44843,5.19841],
  ["\\frac{\\sin(x+y)}{x}",33.47908,10.09998,3.44841],
  ["\\frac{1}{\\cos(x-y)}",34.4513,8.44843,5.19841],
  ["\\frac{\\log(x+1)}{x}",33.65358,10.09998,3.44841],
  ["\\frac{1}{\\sinh(2t)}",29.92235,8.44843,5.19841],
  ["\\frac{\\cosh(y)}{x}",28.08324,10.09998,3.44841],
  ["\\frac{1}{\\tanh(z)}",28.70222,8.44843,5.19841],
  ["\\frac{\\sin(x_i)}{x}",26.20126,10.09998,3.44841],
  ["\\frac{1}{\\cos(a+b)}",33.35303,8.44843,5.19841],
  ["\\frac{\\sin(\\theta+\\phi)}{x}",33.47021,10.09998,3.44841],
  ["\\frac{1}{\\ln(x^2)}",23.76817,8.44843,5.19841],
  ["\\frac{\\sin(2t)}{x}",25.50566,10.09998,3.44841],
  ["\\frac{1}{\\cos(3t)}",26.36678,8.44843,5.19841],
  ["\\frac{\\sin(4x)}{x}",27.01955,10.09998,3.44841],
  ["\\frac{1}{\\sin^2(\\theta)}",26.4258,8.44843,5.3083],
  ["\\frac{\\cos^2(\\theta)}{x}",27.28691,11.08998,3.44841],
  ["\\frac{1}{\\sin(\\pi x)}",27.96089,8.44843,5.19841],
  ["\\frac{\\arctan(2x)}{x}",39.36543,10.09998,3.44841],
  ["\\frac{1}{\\cot(x-y)}",34.40823,8.44843,5.19841],
  ["\\frac{\\sin(x)}{\\cos(x)}",23.89453,10.09998,5.19841],
  ["\\frac{\\sin^2(x)}{\\cos^2(x)}",27.79736,11.08998,5.19841],
  ["\\frac{\\ln(x+1)}{\\ln(x)}",29.99039,10.09998,5.19841],
  ["\\frac{\\sin(x+y)}{\\cos(x-y)}",34.4513,10.09998,5.19841],
  ["\\frac{\\sin(2x)}{2x}",27.01955,10.09998,3.44841],
  ["\\tfrac{\\sin(x)}{x}",23.03342,10.09998,3.44841],
  ["y=\\frac{\\cos(\\theta)}{\\sin(\\theta)}",41.9789,10.09998,5.19841],
  ["\\frac{\\sinh(t)}{\\cosh(t)}=y",45.39215,10.09998,5.19841]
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
console.log('Parenthesized functions in inline fractions match measured pdfTeX boxes in the editor and saved HTML');
