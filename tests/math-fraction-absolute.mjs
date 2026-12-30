import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// pdfTeX 10pt, amsmath and amssymb. Recreate the reference boxes with
// python3 tests/bench/verify-fractions.py. The last two numbers measure
// the separate distances above and below the surrounding text baseline.
const rows=[
  ["\\frac{|x|}{2}",11.68472,10.09998,3.44841],
  ["\\frac{1}{|x|}",11.68472,8.44843,5.19841],
  ["\\frac{|x-y|}{2}",22.24149,10.09998,3.44841],
  ["\\frac{1}{|x-y|}",22.24149,8.44843,5.19841],
  ["\\frac{|x|^2}{2}",15.58755,11.08998,3.44841],
  ["\\frac{1}{|x|^2}",15.58755,8.44843,5.19841],
  ["\\frac{|1+x|^n}{2}",26.71376,10.09998,3.44841],
  ["\\frac{1}{|1+x|^n}",26.71376,8.44843,5.19841],
  ["\\frac{2|x|}{2}",15.67085,10.09998,3.44841],
  ["\\frac{1}{2|x|}",15.67085,8.44843,5.19841],
  ["\\frac{|a|+|b|}{2}",25.89322,10.09998,3.44841],
  ["\\frac{1}{|a|+|b|}",25.89322,8.44843,5.19841],
  ["\\frac{|a+b|-|a|}{2}",36.48088,10.09998,3.44841],
  ["\\frac{1}{|a+b|-|a|}",36.48088,8.44843,5.19841],
  ["\\frac{|(x-y)^2|}{2}",32.39435,11.08998,3.44841],
  ["\\frac{1}{|(x-y)^2|}",32.39435,8.44843,5.19841],
  ["\\frac{|[x+y]|}{2}",26.65819,10.09998,3.44841],
  ["\\frac{1}{|[x+y]|}",26.65819,8.44843,5.19841],
  ["\\frac{|x_i-y_j|}{2}",28.89403,10.32219,3.44841],
  ["\\frac{1}{|x_i-y_j|}",28.89403,8.44843,5.42062],
  ["\\frac{|\\alpha|}{2}",12.34875,10.09998,3.44841],
  ["\\frac{1}{|\\alpha|}",12.34875,8.44843,5.19841],
  ["\\frac{\\lvert x\\rvert}{2}",11.68472,10.09998,3.44841],
  ["\\frac{1}{\\lvert x\\rvert}",11.68472,8.44843,5.19841],
  ["\\frac{\\lvert a-b\\rvert^2}{2}",25.15715,11.08998,3.44841],
  ["\\frac{1}{\\lvert a-b\\rvert^2}",25.15715,8.44843,5.19841],
  ["\\frac{\\lvert \\alpha x+\\beta\\rvert}{2}",27.91653,10.09998,3.44841],
  ["\\frac{1}{\\lvert \\alpha x+\\beta\\rvert}",27.91653,8.44843,5.19841],
  ["\\frac{\\lvert x_i^2+y\\rvert}{2}",26.03322,11.33997,3.44841],
  ["\\frac{1}{\\lvert x_i^2+y\\rvert}",26.03322,8.44843,6.01445],
  ["\\frac{1+\\lvert x-2\\rvert}{2}",32.04591,10.09998,3.44841],
  ["\\frac{1}{1+\\lvert x-2\\rvert}",32.04591,8.44843,5.19841],
  ["\\frac{\\lvert\\lvert x\\rvert-y\\rvert}{2}",26.99149,10.09998,3.44841],
  ["\\frac{1}{\\lvert\\lvert x\\rvert-y\\rvert}",26.99149,8.44843,5.19841],
  ["\\frac{\\lvert (x+y)^2-1\\rvert^n}{2}",47.42339,11.08998,3.44841],
  ["\\frac{1}{\\lvert (x+y)^2-1\\rvert^n}",47.42339,8.44843,5.19841],
  ["\\frac{\\vert y\\vert}{2}",11.45674,10.09998,3.44841],
  ["\\frac{1}{\\vert y\\vert}",11.45674,8.44843,5.19841],
  ["\\frac{\\Vert x\\Vert}{2}",15.12918,10.09998,3.44841],
  ["\\frac{1}{\\Vert x\\Vert}",15.12918,8.44843,5.19841],
  ["\\frac{\\Vert u-v\\Vert^2}{2}",29.72655,11.08998,3.44841],
  ["\\frac{1}{\\Vert u-v\\Vert^2}",29.72655,8.44843,5.19841],
  ["\\frac{\\|x\\|}{2}",15.12918,10.09998,3.44841],
  ["\\frac{1}{\\|x\\|}",15.12918,8.44843,5.19841],
  ["\\frac{\\|u-v\\|^2}{2}",29.72655,11.08998,3.44841],
  ["\\frac{1}{\\|u-v\\|^2}",29.72655,8.44843,5.19841],
  ["\\frac{\\lVert x\\rVert}{2}",15.12918,10.09998,3.44841],
  ["\\frac{1}{\\lVert x\\rVert}",15.12918,8.44843,5.19841],
  ["\\frac{\\lVert u+v\\rVert}{2}",25.71262,10.09998,3.44841],
  ["\\frac{1}{\\lVert u+v\\rVert}",25.71262,8.44843,5.19841],
  ["\\frac{\\lVert u-v\\rVert^2}{2}",29.72655,11.08998,3.44841],
  ["\\frac{1}{\\lVert u-v\\rVert^2}",29.72655,8.44843,5.19841],
  ["\\frac{\\lVert\\alpha v\\rVert}{2}",20.0444,10.09998,3.44841],
  ["\\frac{1}{\\lVert\\alpha v\\rVert}",20.0444,8.44843,5.19841],
  ["\\frac{\\lVert x_i+y_j\\rVert^p}{2}",36.42593,10.32219,3.44841],
  ["\\frac{1}{\\lVert x_i+y_j\\rVert^p}",36.42593,8.44843,5.42062],
  ["\\frac{\\lVert x\\rVert+\\lVert y\\rVert}{2}",33.7693,10.09998,3.44841],
  ["\\frac{1}{\\lVert x\\rVert+\\lVert y\\rVert}",33.7693,8.44843,5.19841],
  ["\\frac{\\lVert(x+y)\\rVert^2}{2}",35.7277,11.08998,3.44841],
  ["\\frac{1}{\\lVert(x+y)\\rVert^2}",35.7277,8.44843,5.19841],
  ["\\frac{\\lVert \\lvert x\\rvert-y\\rVert}{2}",30.43594,10.09998,3.44841],
  ["\\frac{1}{\\lVert \\lvert x\\rvert-y\\rVert}",30.43594,8.44843,5.19841],
  ["\\frac{\\lvert \\lVert u\\rVert-\\lVert v\\rVert\\rvert}{2}",38.76817,10.09998,3.44841],
  ["\\frac{1}{\\lvert \\lVert u\\rVert-\\lVert v\\rVert\\rvert}",38.76817,8.44843,5.19841]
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
console.log('Absolute values and norms in both positions of an inline fraction match pdfTeX');
