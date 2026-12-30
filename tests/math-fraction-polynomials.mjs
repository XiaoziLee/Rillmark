import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// pdfTeX 10pt, amsmath and amssymb. Recreate the reference boxes with
// python3 tests/bench/verify-fractions.py. The last two numbers measure
// the separate distances above and below the surrounding text baseline.
const rows=[
  ["\\frac{2x+1}{x}",21.0459,8.44843,3.44841],
  ["\\frac{1}{3x-1}",21.157,8.44843,4.28175],
  ["\\frac{ax+b}{x}",20.92795,8.79842,3.44841],
  ["\\frac{1}{a-bx}",21.03905,8.44843,4.28175],
  ["\\frac{x^2+2x+1}{x}",35.62238,10.17732,3.44841],
  ["\\frac{1}{x^2-2x+1}",35.73347,8.44843,4.28175],
  ["\\frac{a^2+2ab+b^2}{x}",42.17824,10.17732,3.44841],
  ["\\frac{1}{ax^2+bx+c}",39.07817,8.44843,4.28175],
  ["\\frac{x+y+z}{x}",27.62698,8.79442,3.44841],
  ["\\frac{1}{a+b-c}",26.21698,8.44843,4.28175],
  ["\\frac{-b+c}{x}",21.87933,8.79842,3.44841],
  ["\\frac{1}{2x^2-3x+4}",39.7196,8.44843,4.28175],
  ["\\frac{-x}{x}",13.18474,8.27066,3.44841],
  ["\\frac{1}{-x^2}",17.08757,8.44843,4.28175],
  ["\\frac{-2x}{x}",17.17087,8.44843,3.44841],
  ["\\frac{1}{1-x-y}",27.72763,8.44843,4.80951],
  ["\\frac{xy+yz+zx}{x}",40.57614,8.79442,3.44841],
  ["\\frac{1}{a_1x+b_1}",28.73361,8.44843,4.44841],
  ["\\frac{x_1+x_2+x_3}{x}",39.99051,8.43332,3.44841],
  ["\\frac{1}{a^2+b^2+c^2}",37.81438,8.44843,4.28175],
  ["\\frac{xy-zt}{x}",24.62001,8.79442,3.44841],
  ["\\frac{1}{x_i y_i + x_j y_j}",39.52695,8.44843,5.42062],
  ["\\frac{\\alpha x+\\beta}{x}",23.16653,9.32217,3.44841],
  ["\\frac{1}{\\pi r^2+1}",25.2836,8.44843,4.28175],
  ["\\frac{\\theta+\\phi}{x}",17.37152,9.32217,3.44841],
  ["\\frac{1}{\\alpha-\\beta}",18.7429,8.44843,4.80951],
  ["\\frac{2\\pi r+2\\pi h}{x}",34.97612,8.79842,3.44841],
  ["\\frac{1}{\\Delta x-\\Delta y}",30.63043,8.44843,4.80951],
  ["\\frac{a\\sin x+b\\cos x}{x}",51.48407,8.79842,3.44841],
  ["\\frac{1}{\\sin x+\\cos x}",40.89828,8.44843,4.28175],
  ["\\frac{\\sin^2 x+\\cos^2 x}{x}",48.70395,10.17732,3.44841],
  ["\\frac{1}{1-\\cos x}",29.24638,8.44843,4.28175],
  ["\\frac{\\cos 2x-1}{x}",33.23251,8.44843,3.44841],
  ["\\frac{1}{1+\\ln x}",25.1061,8.44843,4.28175],
  ["\\frac{\\ln x-\\ln y}{x}",33.58414,9.32217,3.44841],
  ["\\frac{1}{\\sin x-\\sin y}",39.92029,8.44843,4.80951],
  ["\\frac{\\cos(x)+\\cos(y)}{x}",51.3,10.09998,3.44841],
  ["\\frac{1}{x-\\sin x}",28.93387,8.44843,4.28175],
  ["\\frac{1+\\exp x}{x}",30.59918,8.97218,3.44841],
  ["\\frac{1}{\\sin(x)-x}",33.81816,8.44843,5.19841]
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
console.log('Signed sums and products in inline fractions match pdfTeX');
