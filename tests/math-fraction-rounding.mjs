import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// pdfTeX 10pt, amsmath and amssymb. Recreate the reference boxes with
// python3 tests/bench/verify-fractions.py. The last two numbers measure
// the separate distances above and below the surrounding text baseline.
const rows=[
  ["\\frac{\\lfloor x\\rfloor}{2}",14.26807,10.09998,3.44841],
  ["\\frac{1}{\\lfloor x\\rfloor}",14.26807,8.44843,5.19841],
  ["\\frac{\\lceil y\\rceil}{2}",14.04008,10.09998,3.44841],
  ["\\frac{1}{\\lceil y\\rceil}",14.04008,8.44843,5.19841],
  ["\\frac{\\lfloor x+y\\rfloor^2}{2}",28.61656,11.08998,3.44841],
  ["\\frac{1}{\\lfloor x+y\\rfloor^2}",28.61656,8.44843,5.19841],
  ["\\frac{\\lceil 1-x\\rceil^n}{2}",29.4082,10.09998,3.44841],
  ["\\frac{1}{\\lceil 1-x\\rceil^n}",29.4082,8.44843,5.19841],
  ["\\frac{\\lfloor x_i\\rfloor}{2}",17.43591,10.09998,3.44841],
  ["\\frac{1}{\\lfloor x_i\\rfloor}",17.43591,8.44843,5.19841],
  ["\\frac{\\lceil y_j\\rceil}{2}",17.52478,10.32219,3.44841],
  ["\\frac{1}{\\lceil y_j\\rceil}",17.52478,8.44843,5.42062],
  ["\\frac{\\lfloor (x+1)^2\\rfloor}{2}",34.54597,11.08998,3.44841],
  ["\\frac{1}{\\lfloor (x+1)^2\\rfloor}",34.54597,8.44843,5.19841],
  ["\\frac{\\lceil [x-y]^2\\rceil}{2}",33.25546,11.08998,3.44841],
  ["\\frac{1}{\\lceil [x-y]^2\\rceil}",33.25546,8.44843,5.19841],
  ["\\frac{(\\lceil x\\rceil+1)}{2}",30.64314,10.09998,3.44841],
  ["\\frac{1}{(\\lceil x\\rceil+1)}",30.64314,8.44843,5.19841],
  ["\\frac{[\\lfloor x-y\\rfloor]}{2}",29.35263,10.09998,3.44841],
  ["\\frac{1}{[\\lfloor x-y\\rfloor]}",29.35263,8.44843,5.19841],
  ["\\frac{\\lceil\\lfloor x\\rfloor\\rceil}{2}",21.60141,10.09998,3.44841],
  ["\\frac{1}{\\lceil\\lfloor x\\rfloor\\rceil}",21.60141,8.44843,5.19841],
  ["\\frac{\\lfloor\\lceil y\\rceil\\rfloor}{2}",21.37343,10.09998,3.44841],
  ["\\frac{1}{\\lfloor\\lceil y\\rceil\\rfloor}",21.37343,8.44843,5.19841],
  ["\\frac{\\lceil x\\rceil\\lfloor y\\rfloor}{2}",25.90816,10.09998,3.44841],
  ["\\frac{1}{\\lceil x\\rceil\\lfloor y\\rfloor}",25.90816,8.44843,5.19841],
  ["\\frac{a\\lfloor x\\rfloor b}{2}",22.12238,10.09998,3.44841],
  ["\\frac{1}{a\\lfloor x\\rfloor b}",22.12238,8.44843,5.19841],
  ["\\frac{\\lfloor\\alpha+\\beta\\rfloor}{2}",25.96515,10.09998,3.44841],
  ["\\frac{1}{\\lfloor\\alpha+\\beta\\rfloor}",25.96515,8.44843,5.19841],
  ["\\frac{\\lceil -x\\rceil}{2}",20.51808,10.09998,3.44841],
  ["\\frac{1}{\\lceil -x\\rceil}",20.51808,8.44843,5.19841],
  ["\\frac{\\lfloor x\\rfloor_i}{2}",17.43591,10.09998,3.44841],
  ["\\frac{1}{\\lfloor x\\rfloor_i}",17.43591,8.44843,5.19841],
  ["\\frac{\\lceil x\\rceil^{10}}{2}",21.57373,11.08998,3.44841],
  ["\\frac{1}{\\lceil x\\rceil^{10}}",21.57373,8.44843,5.19841]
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
console.log('Fixed floor and ceiling signs in both fraction positions match pdfTeX');
