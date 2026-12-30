import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// pdfTeX 10pt, amsmath and amssymb. Recreate the reference boxes with
// python3 tests/bench/verify-fractions.py. The last two numbers measure
// the separate distances above and below the surrounding text baseline.
const rows=[
  ["\\frac{(a+b)(c-d)}{2}",42.87991,10.09998,3.44841],
  ["\\frac{1}{(a+b)(c-d)}",42.87991,8.44843,5.19841],
  ["\\frac{(x+1)}{2}",23.3098,10.09998,3.44841],
  ["\\frac{1}{(x+1)}",23.3098,8.44843,5.19841],
  ["\\frac{(a-b)}{b}",22.75435,10.09998,3.44841],
  ["\\frac{x}{(1-x)}",23.4209,6.9512,5.19841],
  ["\\frac{(-x)}{y}",19.43477,10.09998,4.80951],
  ["\\frac{1}{(-x)}",19.43477,8.44843,5.19841],
  ["\\frac{2(x+1)}{x}",27.29593,10.09998,3.44841],
  ["\\frac{x}{3(x-1)}",27.40703,6.9512,5.19841],
  ["\\frac{x(x+1)}{2}",27.84453,10.09998,3.44841],
  ["\\frac{1}{x(x-1)}",27.95563,8.44843,5.19841],
  ["\\frac{(1+x)y}{2}",27.61655,10.09998,3.44841],
  ["\\frac{1}{(1-x)y}",27.72765,8.44843,5.19841],
  ["\\frac{a(b+c)-d}{e}",36.62988,10.09998,3.44841],
  ["\\frac{a}{b(c-d)+e}",36.08635,6.9512,5.19841],
  ["\\frac{x(2x+1)}{2}",31.83066,10.09998,3.44841],
  ["\\frac{2}{(2x+1)x}",31.83066,8.44843,5.19841],
  ["\\frac{(x^2-1)}{(x+1)}",27.32373,11.08998,5.19841],
  ["\\frac{(x+1)}{(x^2-1)}",27.32373,10.09998,5.19841],
  ["\\frac{(a+b+c)}{2}",32.35591,10.09998,3.44841],
  ["\\frac{1}{(a-b+c)}",32.46701,8.44843,5.19841],
  ["\\frac{(a^2+b^2)}{(x_i+x_j)}",30.7621,11.08998,5.42062],
  ["\\frac{(x_1+x_2)}{(y_1-y_2)}",31.66406,10.09998,5.19841],
  ["\\frac{(x-1)^2}{2}",27.32373,11.08998,3.44841],
  ["\\frac{2}{(x-1)^2}",27.32373,8.44843,5.19841],
  ["\\frac{(a+b)^n}{n}",27.54724,10.09998,3.44841],
  ["\\frac{1}{(a+b)^n}",27.54724,8.44843,5.19841],
  ["\\frac{(x+y)^{n+1}}{x}",37.07622,11.20113,3.44841],
  ["\\frac{x}{(x-y)^{n-1}}",37.46507,6.9512,5.19841],
  ["\\frac{(1+x)^2}{(1-x)^2}",27.32373,11.08998,5.19841],
  ["\\frac{2(x+1)^3}{(1-x)^2}",31.19876,11.08998,5.19841],
  ["\\frac{(a+b)^2-(a-b)^2}{4ab}",57.05328,11.08998,3.44841],
  ["\\frac{1}{(a+b)^2+(c-d)^2}",56.8245,8.44843,5.19841],
  ["\\frac{(x^2+1)^2}{2}",31.11546,11.08998,3.44841],
  ["\\frac{1}{(x^2+1)^2}",31.11546,8.44843,5.19841],
  ["\\frac{(\\alpha+\\beta)x}{2}",29.41656,10.09998,3.44841],
  ["\\frac{x}{(\\alpha-\\beta)y}",29.29968,6.9512,5.19841],
  ["\\frac{(\\alpha+\\beta)^2}{2}",28.78467,11.08998,3.44841],
  ["\\frac{1}{(\\alpha-\\beta)^2}",28.89577,8.44843,5.19841],
  ["\\frac{(x+1)\\sin x}{x}",40.42467,10.09998,3.44841],
  ["\\frac{\\cos x}{(1+x)\\cos x}",41.28578,6.9512,5.19841],
  ["\\frac{(2xy-3z)}{2}",35.82146,10.09998,3.44841],
  ["\\frac{1}{(2xy-3z)}",35.82146,8.44843,5.19841],
  ["\\frac{x(y+z)t}{2}",30.75894,10.09998,3.44841],
  ["\\frac{1}{x(y+z)t}",30.75894,8.44843,5.19841],
  ["\\frac{(1+r)^{12}}{1}",30.00899,11.08998,3.44841],
  ["\\frac{1}{(1+r)^{12}}",30.00899,8.44843,5.19841]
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
console.log('Fixed parentheses, products and powers in numerator and denominator match pdfTeX');
