import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// pdfTeX 10pt, amsmath and amssymb. Recreate the reference boxes with
// python3 tests/bench/verify-fractions.py. The last two numbers measure
// the separate distances above and below the surrounding text baseline.
const rows=[
  ["\\frac{\\sin[x]}{2}",21.31119,10.09998,3.44841],
  ["\\frac{1}{\\sin[x]}",21.31119,8.44843,5.19841],
  ["\\frac{\\cos[2x]}{2}",26.15843,10.09998,3.44841],
  ["\\frac{1}{\\cos[2x]}",26.15843,8.44843,5.19841],
  ["\\frac{\\sin[-x]}{2}",27.5612,10.09998,3.44841],
  ["\\frac{1}{\\sin[-x]}",27.5612,8.44843,5.19841],
  ["\\frac{\\log[1+x]}{2}",31.93135,10.09998,3.44841],
  ["\\frac{1}{\\log[1+x]}",31.93135,8.44843,5.19841],
  ["\\frac{\\exp[-x^2]}{2}",33.78905,11.08998,3.44841],
  ["\\frac{1}{\\exp[-x^2]}",33.78905,8.44843,5.19841],
  ["\\frac{\\sin[(x+1)^2]}{2}",41.5891,11.08998,3.44841],
  ["\\frac{1}{\\sin[(x+1)^2]}",41.5891,8.44843,5.19841],
  ["\\frac{\\cos[x_i+y_j]}{2}",39.27051,10.32219,3.44841],
  ["\\frac{1}{\\cos[x_i+y_j]}",39.27051,8.44843,5.42062],
  ["\\frac{\\arctan[x+y]}{2}",44.10274,10.09998,3.44841],
  ["\\frac{1}{\\arctan[x+y]}",44.10274,8.44843,5.19841],
  ["\\frac{\\sin^2[x]}{2}",25.21402,11.08998,3.44841],
  ["\\frac{1}{\\sin^2[x]}",25.21402,8.44843,5.3083],
  ["\\frac{\\log_2[x]}{2}",25.70914,10.21107,3.44841],
  ["\\frac{1}{\\log_2[x]}",25.70914,8.44843,5.30951],
  ["\\frac{\\cos[\\theta+\\pi]}{2}",32.72824,10.09998,3.44841],
  ["\\frac{1}{\\cos[\\theta+\\pi]}",32.72824,8.44843,5.19841],
  ["\\frac{\\exp[1+[x+y]]}{2}",48.73471,10.09998,3.44841],
  ["\\frac{1}{\\exp[1+[x+y]]}",48.73471,8.44843,5.19841]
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
console.log('Operator spacing and signed square-bracket arguments match pdfTeX in prose and exported HTML');
