import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// pdfTeX 10pt, amsmath and amssymb. Recreate the reference boxes with
// python3 tests/bench/verify-fractions.py. The last two numbers measure
// the separate distances above and below the surrounding text baseline.
const rows=[
  ["\\frac{\\lVert x\\rVert_2}{2}",19.03201,10.09998,3.44841],
  ["\\frac{1}{\\lVert x\\rVert_2}",19.03201,8.44843,5.19841],
  ["\\frac{\\lVert x-y\\rVert_1}{2}",29.58878,10.09998,3.44841],
  ["\\frac{1}{\\lVert x-y\\rVert_1}",29.58878,8.44843,5.19841],
  ["\\frac{\\lVert a+b\\rVert_p}{2}",28.78622,10.32219,3.44841],
  ["\\frac{1}{\\lVert a+b\\rVert_p}",28.78622,8.44843,5.42062],
  ["\\frac{\\lVert x\\rVert_2^2}{2}",19.03201,11.33997,3.44841],
  ["\\frac{1}{\\lVert x\\rVert_2^2}",19.03201,8.44843,5.90433],
  ["\\frac{\\lVert x-y\\rVert^2_2}{2}",29.58878,11.33997,3.44841],
  ["\\frac{1}{\\lVert x-y\\rVert^2_2}",29.58878,8.44843,5.90433],
  ["\\frac{\\lVert \\alpha v\\rVert_i^n}{2}",24.9484,10.34996,3.44841],
  ["\\frac{1}{\\lVert \\alpha v\\rVert_i^n}",24.9484,8.44843,5.72957],
  ["\\frac{\\|u-v\\|_{2}}{2}",29.72655,10.09998,3.44841],
  ["\\frac{1}{\\|u-v\\|_{2}}",29.72655,8.44843,5.19841],
  ["\\frac{\\|x\\|_p^p}{2}",19.32773,11.32217,3.44841],
  ["\\frac{1}{\\|x\\|_p^p}",19.32773,8.44843,5.70987],
  ["\\frac{\\|y\\|_{10}}{2}",22.20686,10.09998,3.44841],
  ["\\frac{1}{\\|y\\|_{10}}",22.20686,8.44843,5.19841],
  ["\\frac{\\|x\\|_{i+1}}{2}",26.83884,10.18333,3.44841],
  ["\\frac{1}{\\|x\\|_{i+1}}",26.83884,8.44843,5.28177],
  ["\\frac{\\Vert x\\Vert_i^j}{2}",18.86504,12.09679,3.44841],
  ["\\frac{1}{\\Vert x\\Vert_i^j}",18.86504,8.44843,7.09679],
  ["\\frac{\\Vert y\\Vert_y^j}{2}",19.2334,12.4223,3.44841],
  ["\\frac{1}{\\Vert y\\Vert_y^j}",19.2334,8.44843,6.88943],
  ["\\frac{|x|_i}{2}",14.85257,10.09998,3.44841],
  ["\\frac{1}{|x|_i}",14.85257,8.44843,5.19841],
  ["\\frac{|x-y|_{n-1}}{2}",35.96504,10.18333,3.44841],
  ["\\frac{1}{|x-y|_{n-1}}",35.96504,8.44843,5.28177],
  ["\\frac{|x|_0^1}{2}",15.58755,11.33997,3.44841],
  ["\\frac{1}{|x|_0^1}",15.58755,8.44843,5.90433],
  ["\\frac{|x|_a^b}{2}",16.05687,11.58997,3.44841],
  ["\\frac{1}{|x|_a^b}",16.05687,8.44843,5.57216],
  ["\\frac{\\lvert x\\rvert_j}{2}",15.42058,10.32219,3.44841],
  ["\\frac{1}{\\lvert x\\rvert_j}",15.42058,8.44843,5.42062],
  ["\\frac{\\lvert x+y\\rvert_\\alpha^2}{2}",27.19698,11.33997,3.44841],
  ["\\frac{1}{\\lvert x+y\\rvert_\\alpha^2}",27.19698,8.44843,5.4484],
  ["\\frac{(x+y)_i}{2}",26.79826,10.09998,3.44841],
  ["\\frac{1}{(x+y)_i}",26.79826,8.44843,5.19841],
  ["\\frac{(x-y)_{ij}}{2}",30.14522,10.32219,3.44841],
  ["\\frac{1}{(x-y)_{ij}}",30.14522,8.44843,5.42062],
  ["\\frac{(x_j+y_j)_k^2}{2}",35.22253,11.33997,3.44841],
  ["\\frac{1}{(x_j+y_j)_k^2}",35.22253,8.44843,6.15433],
  ["\\frac{(x+1)_{j+1}}{2}",35.58746,10.32219,3.44841],
  ["\\frac{1}{(x+1)_{j+1}}",35.58746,8.44843,5.42062],
  ["\\frac{(a+b)_0^n}{2}",27.54724,10.34996,3.44841],
  ["\\frac{1}{(a+b)_0^n}",27.54724,8.44843,5.61945],
  ["\\frac{[x]_0^1}{2}",15.36536,11.33997,3.44841],
  ["\\frac{1}{[x]_0^1}",15.36536,8.44843,5.90433],
  ["\\frac{[a+b]_{n+1}}{2}",34.36682,10.18333,3.44841],
  ["\\frac{1}{[a+b]_{n+1}}",34.36682,8.44843,5.28177],
  ["\\frac{[x_i-y_i]_j^2}{2}",32.00665,12.31218,3.44841],
  ["\\frac{1}{[x_i-y_i]_j^2}",32.00665,8.44843,6.98666],
  ["\\frac{\\{x\\}_{ij}}{2}",21.53288,10.32219,3.44841],
  ["\\frac{1}{\\{x\\}_{ij}}",21.53288,8.44843,5.42062],
  ["\\frac{\\{a+b\\}_n^2}{2}",29.49167,11.33997,3.44841],
  ["\\frac{1}{\\{a+b\\}_n^2}",29.49167,8.44843,5.4484],
  ["\\frac{|\\lVert x\\rVert_2-\\lVert y\\rVert_2|}{2}",46.43607,10.09998,3.44841],
  ["\\frac{1}{|\\lVert x\\rVert_2-\\lVert y\\rVert_2|}",46.43607,8.44843,5.19841],
  ["\\frac{\\lVert(x+y)_i\\rVert_2^2}{2}",38.89555,11.33997,3.44841],
  ["\\frac{1}{\\lVert(x+y)_i\\rVert_2^2}",38.89555,8.44843,5.90433],
  ["\\frac{[(x-y)_i^2]_{n+1}}{2}",45.61795,11.33997,3.44841],
  ["\\frac{1}{[(x-y)_i^2]_{n+1}}",45.61795,8.44843,6.01445],
  ["\\frac{(\\|x\\|_p^p+1)_{j}}{2}",39.43866,11.32217,3.44841],
  ["\\frac{1}{(\\|x\\|_p^p+1)_{j}}",39.43866,8.44843,5.70987]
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
console.log('Subscripts and paired scripts on fixed delimiters match pdfTeX across both sides of the fraction rule');
