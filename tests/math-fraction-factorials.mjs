import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// pdfTeX 10pt, amsmath and amssymb. Recreate the reference boxes with
// python3 tests/bench/verify-fractions.py. The last two numbers measure
// the separate distances above and below the surrounding text baseline.
const rows=[
  ["\\frac{n!}{2}",9.60722,8.79842,3.44841],
  ["\\frac{1}{n!}",9.60722,8.44843,3.44841],
  ["\\frac{k!}{2}",9.08406,8.79842,3.44841],
  ["\\frac{1}{k!}",9.08406,8.44843,3.44841],
  ["\\frac{10!}{2}",12.63615,8.79842,3.44841],
  ["\\frac{1}{10!}",12.63615,8.44843,3.44841],
  ["\\frac{n!!}{2}",11.87112,8.79842,3.44841],
  ["\\frac{1}{n!!}",11.87112,8.44843,3.44841],
  ["\\frac{(n-1)!}{2}",26.0934,10.09998,3.44841],
  ["\\frac{1}{(n-1)!}",26.0934,8.44843,5.19841],
  ["\\frac{(n+1)!}{2}",25.9823,10.09998,3.44841],
  ["\\frac{1}{(n+1)!}",25.9823,8.44843,5.19841],
  ["\\frac{(n-k)!}{2}",26.52744,10.09998,3.44841],
  ["\\frac{1}{(n-k)!}",26.52744,8.44843,5.19841],
  ["\\frac{k!(n-k)!}{2}",33.2115,10.09998,3.44841],
  ["\\frac{1}{k!(n-k)!}",33.2115,8.44843,5.19841],
  ["\\frac{n!+1}{2}",19.73227,8.79842,3.44841],
  ["\\frac{1}{n!+1}",19.73227,8.44843,4.28175],
  ["\\frac{1+n!}{2}",19.73227,8.79842,3.44841],
  ["\\frac{1}{1+n!}",19.73227,8.44843,4.28175],
  ["\\frac{n!+k!}{2}",22.4302,8.79842,3.44841],
  ["\\frac{1}{n!+k!}",22.4302,8.44843,4.28175],
  ["\\frac{2n!}{2}",13.59335,8.79842,3.44841],
  ["\\frac{1}{2n!}",13.59335,8.44843,3.44841],
  ["\\frac{3!x}{2}",13.18475,8.79842,3.44841],
  ["\\frac{1}{3!x}",13.18475,8.44843,3.44841],
  ["\\frac{(2n)!}{2}",19.84338,10.09998,3.44841],
  ["\\frac{1}{(2n)!}",19.84338,8.44843,5.19841],
  ["\\frac{(2n-1)!!}{2}",32.34343,10.09998,3.44841],
  ["\\frac{1}{(2n-1)!!}",32.34343,8.44843,5.19841],
  ["\\frac{n!/(n-1)!}{2}",37.39786,10.09998,3.44841],
  ["\\frac{1}{n!/(n-1)!}",37.39786,8.44843,5.19841],
  ["\\frac{x_i!}{2}",12.36647,8.96107,3.44841],
  ["\\frac{1}{x_i!}",12.36647,8.44843,4.44841],
  ["\\frac{(x_i+y_j)!}{2}",32.54686,10.32219,3.44841],
  ["\\frac{1}{(x_i+y_j)!}",32.54686,8.44843,5.42062],
  ["\\frac{[n/2]!}{2}",22.21838,10.09998,3.44841],
  ["\\frac{1}{[n/2]!}",22.21838,8.44843,5.19841],
  ["\\frac{\\lfloor n/2\\rfloor!}{2}",25.02393,10.09998,3.44841],
  ["\\frac{1}{\\lfloor n/2\\rfloor!}",25.02393,8.44843,5.19841],
  ["\\frac{n!\\cdot k!}{2}",18.66629,8.79842,3.44841],
  ["\\frac{1}{n!\\cdot k!}",18.66629,8.44843,3.44841],
  ["\\frac{(n!+k!)/(n+k)!}{2}",56.79381,10.09998,3.44841],
  ["\\frac{1}{(n!+k!)/(n+k)!}",56.79381,8.44843,5.19841]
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
console.log('Factorials inside a fraction match pdfTeX in products, double factorials and parenthesized ratios');
