import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// TeX Live 2026, 10pt article with amsmath. Record width, height and
// depth of each \setbox0=\hbox{$\textstyle ...$} in TeX points.
const rows=[
  ["f(y)",19.01166,7.5,2.5],
  ["F(g)",20.72572,7.5,2.5],
  ["g(f)",18.87852,7.5,2.5],
  ["f(x)",19.46533,7.5,2.5],
  ["F(x)",21.31253,7.5,2.5],
  ["f'(y)",21.81721,7.51782,2.5],
  ["F'(g)",23.53128,7.51782,2.5],
  ["g'(f)",21.68408,7.51782,2.5],
  ["f''(T)",26.09383,7.51782,2.5],
  ["f'''(y)",26.42833,7.51782,2.5],
  ["f_i'(y)",21.81721,7.51782,2.60292],
  ["x_i(y)",22.08395,7.5,2.5],
  ["f'(\\nu)",22.132,7.51782,2.5],
  ["f''(\\gamma)",24.59402,7.51782,2.5],
  ["r'(\\Gamma)",21.62274,7.51782,2.5],
  ["A(y)",20.53941,7.5,2.5],
  ["\\sin(y)",25.3172,7.5,2.5],
  ["f'_{i}(g)",21.68408,7.51782,2.60292],
  ["\\theta(y)",18.01163,7.5,2.5],
  ["\\gamma(\\nu)",19.08704,7.5,2.5],
  ["\\nu(\\gamma)",19.08704,7.5,2.5],
  ["\\sin^2(y)",29.80333,8.7175,2.5],
  ["g'(\\theta)",20.68405,7.51782,2.5],
  ["\\cos(\\nu)",26.74309,7.5,2.5],
  ["h(\\pi)",19.59843,7.5,2.5],
  ["F^2(y)",25.34499,8.14003,2.5],
  ["g(\\alpha)",19.3403,7.5,2.5],
  ["r(\\tau)",18.07065,7.5,2.5],
  ["x_{i+1}(T)",34.18005,7.5,2.5],
  ["f'(V)",24.61118,7.51782,2.5],
  ["f'(Y)",24.5834,7.51782,2.5],
  ["g(\\chi)",19.16318,7.5,2.5],
  ["g(\\psi)",19.77896,7.5,2.5],
  ["\\lambda(\\omega)",20.19447,7.5,2.5]
];
await test(async(p,k,f,q)=>{
  const peak=[0,0,0],failures=new Map();
  await mixedMath(p,q,rows,(actual,ref,why)=>{
    for(const [i,key] of ['width','above','below'].entries()){
      const diff=Math.abs(actual[key]-ref[key]);
      peak[i]=Math.max(peak[i],diff);
      if(diff>.08)failures.set(ref.tex,[key,actual[key],ref[key]]);
    }
  });
  if(process.env.RILLMARK_MATH_METRICS)console.log('Maximum errors in pt',peak);
  assert.equal(failures.size,0,JSON.stringify([...failures]));
});
console.log('Single slanted variables use their full advance in parentheses, names, primes and styled export');
