import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// pdfTeX 10pt, amsmath and amssymb. Recreate the reference boxes with
// python3 tests/bench/verify-fractions.py. The last two numbers measure
// the separate distances above and below the surrounding text baseline.
const rows=[
  ["\\frac{\\sin 2x}{x}",22.13525,8.64566,3.44841],
  ["\\frac{1}{\\cos 3x}",22.99637,8.44843,3.44841],
  ["\\frac{\\tan 2t}{x}",22.30054,8.44843,3.44841],
  ["\\frac{1}{\\sin 2\\theta}",21.6248,8.44843,3.44841],
  ["\\frac{\\cos 2\\theta}{x}",22.48592,8.79842,3.44841],
  ["\\frac{1}{\\sin xy}",22.45587,8.44843,4.80951],
  ["\\frac{\\sinh 2t}{x}",25.03806,8.79842,3.44841],
  ["\\frac{1}{\\ln 2x}",18.96718,8.44843,3.44841],
  ["\\frac{\\cos^2 2x}{x}",26.8992,10.17732,3.44841],
  ["\\frac{1}{\\sin xy^2}",26.3587,8.44843,4.80951],
  ["\\frac{\\log_2 3n}{x}",26.9418,9.82217,3.44841],
  ["\\frac{1}{\\ln ax}",19.3187,8.44843,3.44841],
  ["\\frac{\\exp kt}{x}",23.38042,9.32217,3.44841],
  ["\\frac{1}{\\arctan 2x}",34.48114,8.44843,3.44841],
  ["\\frac{2\\sin x}{x}",23.50099,8.64566,3.44841],
  ["\\frac{1}{3\\cos t}",22.84822,8.44843,3.44841],
  ["\\frac{a\\sin x}{x}",23.85251,8.64566,3.44841],
  ["\\frac{1}{b\\sin^2 y}",26.70638,8.44843,4.9194],
  ["\\frac{\\pi\\cos\\theta}{x}",24.793,8.79842,3.44841],
  ["\\frac{1}{r\\cos\\theta}",23.79378,8.44843,3.44841],
  ["\\frac{2\\sin 2x}{x}",27.48712,8.64566,3.44841],
  ["\\frac{1}{2\\cos 2x}",28.34824,8.44843,3.44841],
  ["\\frac{\\sin x\\cos y}{x}",35.89713,9.16942,3.44841],
  ["\\frac{1}{\\sin\\theta\\cos\\theta}",35.1042,8.44843,3.44841],
  ["\\frac{\\sin^2 x\\cos^2 y}{x}",43.70279,10.70108,3.44841],
  ["\\frac{1}{\\sin x\\cos x}",36.1251,8.44843,3.44841],
  ["\\frac{\\ln x\\ln y}{x}",28.69986,9.32217,3.44841],
  ["\\frac{1}{x\\ln x}",20.88152,8.44843,3.44841],
  ["\\frac{2x\\sin x}{x}",28.03572,8.64566,3.44841],
  ["\\frac{1}{2\\sin x\\cos y}",41.249,8.44843,4.80951],
  ["\\frac{2\\cos(x)}{x}",29.2464,10.09998,3.44841],
  ["\\frac{1}{2\\sin(2x)}",32.37141,8.44843,5.19841]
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
console.log('Function products keep coefficients, script spacing and application marks in measured fractions');
