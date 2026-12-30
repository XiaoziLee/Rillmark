import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// TeX Live 2026, 10pt article with amsmath. Record width, height and
// depth of each \setbox0=\hbox{$\textstyle ...$} in TeX points.
const rows=[
  ["\\lim_{x\\to0}",30.88203,6.94444,1.49998],
  ["\\lim_{n\\to\\infty}a_n",47.67259,6.94444,1.49998],
  ["\\lim_{x\\to0} x",38.26393,6.94444,1.49998],
  ["\\limsup_{n\\to\\infty} y",58.92719,6.94444,2.44443],
  ["\\liminf_{n\\to0}",45.12398,6.94444,1.49998],
  ["\\max_{i,j} x",35.41092,4.30554,2.86108],
  ["\\min_{0\\le i\\le n} a_i",51.70729,6.67859,2.79826],
  ["\\sup_{i\\in I} y",34.7902,4.30554,2.97415],
  ["\\inf_{x\\ge0} f(x)",48.56955,7.5,2.79826],
  ["\\lim_{n\\to-\\infty}",41.52676,6.94444,2.33333],
  ["\\lim_{y\\to 0}y",37.58228,6.94444,2.86108],
  ["\\lim_{n\\to\\infty}\\frac1n",44.2867,8.44843,3.44841],
  ["\\min_{x\\ge0} f(x)",53.06955,7.5,2.79826],
  ["\\log_2 y",24.33104,6.94444,2.44443],
  ["\\log_{i,j} y",29.26276,6.94444,3.80553],
  ["x_{i\\to j}",20.73036,4.30554,2.86108],
  ["x_{n\\to\\infty}",27.10309,4.30554,1.49998],
  ["x_{a\\mapsto b}",22.04182,4.30554,1.49998],
  ["\\prod_{n\\to\\infty}x_n",43.65752,7.50006,3.00005],
  ["\\sum_{i\\to j}",25.57068,7.50006,4.36115],
  ["v_{i\\leftarrow j}",19.86232,4.30554,2.86108],
  ["x_{i\\leftrightarrow j}",20.73036,4.30554,2.86108],
  ["x_{\\uparrow}",10.3125,4.30554,2.86108],
  ["T_{\\downarrow}",10.44098,6.83331,2.86108],
  ["T_{\\uparrow\\downarrow}",14.53821,6.83331,2.86108],
  ["\\lim_{x\\to a}",31.23355,6.94444,1.49998],
  ["\\lim_{n\\to12}",35.27676,6.94444,1.49998],
  ["\\lim_{x\\to-1}",37.13205,6.94444,2.33333],
  ["\\lim_{\\alpha\\to0}",31.54607,6.94444,1.49998],
  ["\\lim_{\\beta\\to0} x",38.62334,6.94444,2.86108],
  ["\\lim_{\\Delta\\to0}",32.91678,6.94444,1.49998],
  ["\\lim_{x\\to\\infty} y",41.79637,6.94444,1.94444],
  ["\\lim_{h\\to0}f(x)",52.16101,7.5,2.5],
  ["\\liminf_{k\\to\\infty} x_k",60.88899,6.94444,1.49998],
  ["\\limsup_{i\\to\\infty}",49.88492,6.94444,2.44443],
  ["\\min_{n\\ge 0}",32.34619,6.67859,2.79826],
  ["\\max_{i\\in I}",31.41757,4.30554,2.02971],
  ["\\inf_{y\\in A}",28.37628,6.94444,2.86108],
  ["\\sup_{j\\in J}",29.74277,4.30554,3.80553],
  ["\\min_{x\\ge0}",31.93759,6.67859,2.79826],
  ["\\lim_{x\\to0} \\sin x",52.20836,6.94444,1.49998],
  ["\\min_{i,j}",26.08456,6.67859,2.86108],
  ["\\lim_{t\\to0}v",36.24078,6.94444,1.49998],
  ["\\lim_{t\\to0}f(y)",50.04643,7.5,2.5],
  ["\\lim_{r\\to0}g(x)",50.56372,7.5,2.5],
  ["\\lim_{k\\rightarrow a} a_k",42.99167,6.94444,1.49998],
  ["\\max_{0\\le i<n} y_i",53.26868,4.30554,2.79826]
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
console.log('Text limits use the operator depth, exact arrow widths and a separate gap before the argument');
