import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// pdfTeX 10pt, amsmath and amssymb. Recreate the reference boxes with
// python3 tests/bench/verify-fractions.py. The last two numbers measure
// the separate distances above and below the surrounding text baseline.
const rows=[
  ["\\frac{2\\times 3}{2}",16.62227,8.44843,3.44841],
  ["\\frac{1}{x\\times y}",17.49149,8.44843,4.80951],
  ["\\frac{a^2\\times b^2}{2}",24.30998,10.17732,3.44841],
  ["\\frac{1}{x_i\\times y_j}",24.14403,8.44843,5.42062],
  ["\\frac{(x\\times y)^2}{2}",27.64435,11.08998,3.44841],
  ["\\frac{1}{\\alpha\\times\\beta}",18.7429,8.44843,4.80951],
  ["\\frac{2\\cdot 3}{2}",12.74725,8.44843,3.44841],
  ["\\frac{1}{x\\cdot y}",13.61647,8.44843,4.80951],
  ["\\frac{a^2\\cdot b^2}{2}",20.43497,10.17732,3.44841],
  ["\\frac{1}{x_i\\cdot y_j}",20.26901,8.44843,5.42062],
  ["\\frac{(x\\cdot y)^2}{2}",23.76933,11.08998,3.44841],
  ["\\frac{1}{\\alpha\\cdot\\beta}",14.86789,8.44843,4.80951],
  ["\\frac{2\\div 3}{2}",16.62227,8.44843,3.44841],
  ["\\frac{1}{x\\div y}",17.49149,8.44843,4.80951],
  ["\\frac{a^2\\div b^2}{2}",24.30998,10.17732,3.44841],
  ["\\frac{1}{x_i\\div y_j}",24.14403,8.44843,5.42062],
  ["\\frac{(x\\div y)^2}{2}",27.64435,11.08998,3.44841],
  ["\\frac{1}{\\alpha\\div\\beta}",18.7429,8.44843,4.80951],
  ["\\frac{2\\pm 3}{2}",16.62227,8.44843,3.44841],
  ["\\frac{1}{x\\pm y}",17.49149,8.44843,4.80951],
  ["\\frac{a^2\\pm b^2}{2}",24.30998,10.17732,3.44841],
  ["\\frac{1}{x_i\\pm y_j}",24.14403,8.44843,5.42062],
  ["\\frac{(x\\pm y)^2}{2}",27.64435,11.08998,3.44841],
  ["\\frac{1}{\\alpha\\pm\\beta}",18.7429,8.44843,4.80951],
  ["\\frac{2\\mp 3}{2}",16.62227,8.44843,3.44841],
  ["\\frac{1}{x\\mp y}",17.49149,8.44843,4.80951],
  ["\\frac{a^2\\mp b^2}{2}",24.30998,10.17732,3.44841],
  ["\\frac{1}{x_i\\mp y_j}",24.14403,8.44843,5.42062],
  ["\\frac{(x\\mp y)^2}{2}",27.64435,11.08998,3.44841],
  ["\\frac{1}{\\alpha\\mp\\beta}",18.7429,8.44843,4.80951],
  ["\\frac{2\\ast 3}{2}",14.46948,8.44843,3.44841],
  ["\\frac{1}{x\\ast y}",15.3387,8.44843,4.80951],
  ["\\frac{a^2\\ast b^2}{2}",22.1572,10.17732,3.44841],
  ["\\frac{1}{x_i\\ast y_j}",21.99124,8.44843,5.42062],
  ["\\frac{(x\\ast y)^2}{2}",25.49156,11.08998,3.44841],
  ["\\frac{1}{\\alpha\\ast\\beta}",16.59012,8.44843,4.80951],
  ["\\frac{2\\circ 3}{2}",14.46948,8.44843,3.44841],
  ["\\frac{1}{x\\circ y}",15.3387,8.44843,4.80951],
  ["\\frac{a^2\\circ b^2}{2}",22.1572,10.17732,3.44841],
  ["\\frac{1}{x_i\\circ y_j}",21.99124,8.44843,5.42062],
  ["\\frac{(x\\circ y)^2}{2}",25.49156,11.08998,3.44841],
  ["\\frac{1}{\\alpha\\circ\\beta}",16.59012,8.44843,4.80951],
  ["\\frac{-b\\pm x}{2a}",22.95142,8.79842,3.44841],
  ["\\frac{1}{1\\mp x}",17.17087,8.44843,4.28175],
  ["\\frac{\\pm x}{2}",13.18474,8.27066,3.44841],
  ["\\frac{2}{\\mp x}",13.18474,8.44843,4.28175],
  ["\\frac{x\\cdot y+z}{a\\times b}",23.86307,8.79442,4.28175],
  ["\\frac{a\\times b}{x\\cdot y+z}",23.86307,8.79842,4.80951]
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
console.log('Explicit arithmetic operators in numerator and denominator match pdfTeX');
