import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// pdfTeX 10pt, amsmath and amssymb. Recreate the reference boxes with
// python3 tests/bench/verify-fractions.py. The last two numbers measure
// the separate distances above and below the surrounding text baseline.
const rows=[
  ["\\frac{10}{2}",10.37225,8.44843,3.44841],
  ["\\frac{1}{10}",10.37225,8.44843,3.44841],
  ["\\frac{42}{2}",10.37225,8.44843,3.44841],
  ["\\frac{1}{42}",10.37225,8.44843,3.44841],
  ["\\frac{007}{2}",14.35838,8.44843,3.44841],
  ["\\frac{1}{007}",14.35838,8.44843,3.44841],
  ["\\frac{2026}{2}",18.34451,8.44843,3.44841],
  ["\\frac{1}{2026}",18.34451,8.44843,3.44841],
  ["\\frac{65536}{2}",22.33064,8.44843,3.44841],
  ["\\frac{1}{65536}",22.33064,8.44843,3.44841],
  ["\\frac{1000000}{2}",30.3029,8.44843,3.44841],
  ["\\frac{1}{1000000}",30.3029,8.44843,3.44841],
  ["\\frac{0.5}{2}",12.74725,8.44843,3.44841],
  ["\\frac{1}{0.5}",12.74725,8.44843,3.44841],
  ["\\frac{1.25}{2}",16.73338,8.44843,3.44841],
  ["\\frac{1}{1.25}",16.73338,8.44843,3.44841],
  ["\\frac{9.81}{2}",16.73338,8.44843,3.44841],
  ["\\frac{1}{9.81}",16.73338,8.44843,3.44841],
  ["\\frac{3.14159}{2}",28.69177,8.44843,3.44841],
  ["\\frac{1}{3.14159}",28.69177,8.44843,3.44841],
  ["\\frac{2.00}{2}",16.73338,8.44843,3.44841],
  ["\\frac{1}{2.00}",16.73338,8.44843,3.44841],
  ["\\frac{0.001}{2}",20.71951,8.44843,3.44841],
  ["\\frac{1}{0.001}",20.71951,8.44843,3.44841],
  ["\\frac{12.5}{2}",16.73338,8.44843,3.44841],
  ["\\frac{1}{12.5}",16.73338,8.44843,3.44841],
  ["\\frac{-12.5}{2}",22.9834,8.44843,3.44841],
  ["\\frac{1}{-12.5}",22.9834,8.44843,4.28175],
  ["\\frac{2.5x}{2}",17.28198,8.44843,3.44841],
  ["\\frac{1}{2.5x}",17.28198,8.44843,3.44841],
  ["\\frac{0.1+0.2}{2}",29.23343,8.44843,3.44841],
  ["\\frac{1}{0.1+0.2}",29.23343,8.44843,4.28175],
  ["\\frac{(x+1.5)}{2}",29.67093,10.09998,3.44841],
  ["\\frac{1}{(x+1.5)}",29.67093,8.44843,5.19841],
  ["\\frac{(n-10)!}{2}",30.07953,10.09998,3.44841],
  ["\\frac{1}{(n-10)!}",30.07953,8.44843,5.19841],
  ["\\frac{\\pi/180}{2}",23.38309,10.09998,3.44841],
  ["\\frac{1}{\\pi/180}",23.38309,8.44843,5.19841],
  ["\\frac{12!}{2}",12.63615,8.79842,3.44841],
  ["\\frac{1}{12!}",12.63615,8.44843,3.44841],
  ["\\frac{(2.5x+10)^2}{2}",41.54602,11.08998,3.44841],
  ["\\frac{1}{(2.5x+10)^2}",41.54602,8.44843,5.19841]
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
console.log('Multi-digit and decimal fractions preserve written precision while matching pdfTeX');
