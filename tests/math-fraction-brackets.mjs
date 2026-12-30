import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// pdfTeX 10pt, amsmath and amssymb. Recreate the reference boxes with
// python3 tests/bench/verify-fractions.py. The last two numbers measure
// the separate distances above and below the surrounding text baseline.
const rows=[
  ["\\frac{[a+b]}{2}",20.92102,10.09998,3.44841],
  ["\\frac{1}{[a+b]}",20.92102,8.44843,5.19841],
  ["\\frac{[x]}{2}",11.46252,10.09998,3.44841],
  ["\\frac{1}{[x]}",11.46252,8.44843,5.19841],
  ["\\frac{[x+y]^2}{2}",25.81102,11.08998,3.44841],
  ["\\frac{1}{[x+y]^2}",25.81102,8.44843,5.19841],
  ["\\frac{[(x+1)^2]^n}{2}",36.64442,11.08998,3.44841],
  ["\\frac{1}{[(x+1)^2]^n}",36.64442,8.44843,5.19841],
  ["\\frac{[[x+y]]}{2}",26.43599,10.09998,3.44841],
  ["\\frac{1}{[[x+y]]}",26.43599,8.44843,5.19841],
  ["\\frac{[1-(a+b)^2]}{2}",41.31003,11.08998,3.44841],
  ["\\frac{1}{[1-(a+b)^2]}",41.31003,8.44843,5.19841],
  ["\\frac{(a+[b+c])^2}{2}",40.78654,11.08998,3.44841],
  ["\\frac{1}{(a+[b+c])^2}",40.78654,8.44843,5.19841],
  ["\\frac{[a+b][c-d]}{2}",39.43546,10.09998,3.44841],
  ["\\frac{1}{[a+b][c-d]}",39.43546,8.44843,5.19841],
  ["\\frac{2[x-1]}{2}",25.6848,10.09998,3.44841],
  ["\\frac{1}{2[x-1]}",25.6848,8.44843,5.19841],
  ["\\frac{[x_i+y_j]}{2}",28.56073,10.32219,3.44841],
  ["\\frac{1}{[x_i+y_j]}",28.56073,8.44843,5.42062],
  ["\\frac{[x_i^2+y_j^2]}{2}",29.71385,12.31218,3.44841],
  ["\\frac{1}{[x_i^2+y_j^2]}",29.71385,8.44843,6.98666],
  ["\\frac{[x^2-2xy+y^2]}{2}",48.79147,11.08998,3.44841],
  ["\\frac{1}{[x^2-2xy+y^2]}",48.79147,8.44843,5.19841],
  ["\\frac{[x+1]^{n+1}}{2}",35.03337,11.20113,3.44841],
  ["\\frac{1}{[x+1]^{n+1}}",35.03337,8.44843,5.19841],
  ["\\frac{[x+1]^{10}}{2}",28.89323,11.08998,3.44841],
  ["\\frac{1}{[x+1]^{10}}",28.89323,8.44843,5.19841],
  ["\\frac{[\\alpha+\\beta]}{2}",23.1596,10.09998,3.44841],
  ["\\frac{1}{[\\alpha+\\beta]}",23.1596,8.44843,5.19841],
  ["\\frac{[1+\\theta^2]}{2}",24.97995,11.08998,3.44841],
  ["\\frac{1}{[1+\\theta^2]}",24.97995,8.44843,5.19841],
  ["\\frac{[x\\pm y]}{2}",22.01929,10.09998,3.44841],
  ["\\frac{1}{[x\\pm y]}",22.01929,8.44843,5.19841],
  ["\\frac{[a\\cdot b]}{2}",17.1571,10.09998,3.44841],
  ["\\frac{1}{[a\\cdot b]}",17.1571,8.44843,5.19841],
  ["\\frac{[a\\times b]}{2}",21.03212,10.09998,3.44841],
  ["\\frac{1}{[a\\times b]}",21.03212,8.44843,5.19841],
  ["\\frac{[a+[b+(c+[d+e])]]}{2}",66.17413,10.09998,3.44841],
  ["\\frac{1}{[a+[b+(c+[d+e])]]}",66.17413,8.44843,5.19841],
  ["\\frac{\\lbrack x+y\\rbrack}{2}",21.90819,10.09998,3.44841],
  ["\\frac{1}{\\lbrack x+y\\rbrack}",21.90819,8.44843,5.19841],
  ["\\frac{[1+(x\\div y)]}{2}",38.39436,10.09998,3.44841],
  ["\\frac{1}{[1+(x\\div y)]}",38.39436,8.44843,5.19841],
  ["\\frac{[x-(y\\circ z)]}{2}",36.47423,10.09998,3.44841],
  ["\\frac{1}{[x-(y\\circ z)]}",36.47423,8.44843,5.19841],
  ["\\frac{[(x+y)(x-y)]}{2}",49.49974,10.09998,3.44841],
  ["\\frac{1}{[(x+y)(x-y)]}",49.49974,8.44843,5.19841]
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
console.log('Fixed square brackets, mixed groups and powers follow pdfTeX in prose and exported HTML');
