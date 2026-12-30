import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// pdfTeX 10pt, amsmath and amssymb. Recreate the reference boxes with
// python3 tests/bench/verify-fractions.py. The last two numbers measure
// the separate distances above and below the surrounding text baseline.
const rows=[
  ["\\frac{a/b}{2}",14.35153,10.09998,3.44841],
  ["\\frac{1}{a/b}",14.35153,8.44843,5.19841],
  ["\\frac{n/2}{2}",15.42668,10.09998,3.44841],
  ["\\frac{1}{n/2}",15.42668,8.44843,5.19841],
  ["\\frac{1/x}{2}",15.01808,10.09998,3.44841],
  ["\\frac{1}{1/x}",15.01808,8.44843,5.19841],
  ["\\frac{x/y+1}{2}",25.46375,10.09998,3.44841],
  ["\\frac{1}{x/y+1}",25.46375,8.44843,5.19841],
  ["\\frac{a/b+c/d}{2}",32.3243,10.09998,3.44841],
  ["\\frac{1}{a/b+c/d}",32.3243,8.44843,5.19841],
  ["\\frac{x_i/y_j}{2}",21.99124,10.32219,3.44841],
  ["\\frac{1}{x_i/y_j}",21.99124,8.44843,5.42062],
  ["\\frac{x^2/y^2}{2}",23.14436,11.08998,3.44841],
  ["\\frac{1}{x^2/y^2}",23.14436,8.44843,5.19841],
  ["\\frac{1/(x+1)}{2}",31.39316,10.09998,3.44841],
  ["\\frac{1}{1/(x+1)}",31.39316,8.44843,5.19841],
  ["\\frac{(a/b)^2}{2}",24.5044,11.08998,3.44841],
  ["\\frac{1}{(a/b)^2}",24.5044,8.44843,5.19841],
  ["\\frac{(a+b)/(c-d)}{2}",46.97714,10.09998,3.44841],
  ["\\frac{1}{(a+b)/(c-d)}",46.97714,8.44843,5.19841],
  ["\\frac{[a/b]}{2}",18.87933,10.09998,3.44841],
  ["\\frac{1}{[a/b]}",18.87933,8.44843,5.19841],
  ["\\frac{[(a+b)/x]^2}{2}",39.70584,11.08998,3.44841],
  ["\\frac{1}{[(a+b)/x]^2}",39.70584,8.44843,5.19841],
  ["\\frac{(x/y)^n}{2}",26.49272,10.09998,3.44841],
  ["\\frac{1}{(x/y)^n}",26.49272,8.44843,5.19841],
  ["\\frac{\\lfloor n/2\\rfloor}{2}",22.76003,10.09998,3.44841],
  ["\\frac{1}{\\lfloor n/2\\rfloor}",22.76003,8.44843,5.19841],
  ["\\frac{\\lceil n/2\\rceil}{2}",22.76003,10.09998,3.44841],
  ["\\frac{1}{\\lceil n/2\\rceil}",22.76003,8.44843,5.19841],
  ["\\frac{\\lfloor(n-1)/2\\rfloor}{2}",39.2462,10.09998,3.44841],
  ["\\frac{1}{\\lfloor(n-1)/2\\rfloor}",39.2462,8.44843,5.19841],
  ["\\frac{\\lceil (n+1)/k\\rceil}{2}",39.56914,10.09998,3.44841],
  ["\\frac{1}{\\lceil (n+1)/k\\rceil}",39.56914,8.44843,5.19841],
  ["\\frac{\\alpha/\\beta}{2}",16.59012,10.09998,3.44841],
  ["\\frac{1}{\\alpha/\\beta}",16.59012,8.44843,5.19841],
  ["\\frac{\\pi/2}{2}",15.41083,10.09998,3.44841],
  ["\\frac{1}{\\pi/2}",15.41083,8.44843,5.19841],
  ["\\frac{2\\pi/n}{2}",20.35416,10.09998,3.44841],
  ["\\frac{1}{2\\pi/n}",20.35416,8.44843,5.19841],
  ["\\frac{\\sin(x/2)}{2}",31.11678,10.09998,3.44841],
  ["\\frac{1}{\\sin(x/2)}",31.11678,8.44843,5.19841],
  ["\\frac{\\cos(\\pi/2)}{2}",32.37064,10.09998,3.44841],
  ["\\frac{1}{\\cos(\\pi/2)}",32.37064,8.44843,5.19841],
  ["\\frac{\\log(n/2)}{2}",32.0205,10.09998,3.44841],
  ["\\frac{1}{\\log(n/2)}",32.0205,8.44843,5.19841],
  ["\\frac{(1/x+1/y)}{2}",39.79713,10.09998,3.44841],
  ["\\frac{1}{(1/x+1/y)}",39.79713,8.44843,5.19841]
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
console.log('Inline division and ratios in both fraction positions keep the 7pt slash dimensions of pdfTeX');
