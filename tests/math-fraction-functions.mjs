import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// pdfTeX 10pt, amsmath and amssymb. Recreate the reference boxes with
// python3 tests/bench/verify-fractions.py. The last two numbers measure
// the separate distances above and below the surrounding text baseline.
const rows=[
  ["\\frac{\\sin x}{x}",18.14912,8.64566,3.44841],
  ["\\frac{\\cos x}{t}",19.01024,6.9512,3.44841],
  ["\\frac{\\tan x}{n}",19.8283,8.24287,3.44841],
  ["\\frac{\\cot z}{y}",18.54013,8.24287,4.80951],
  ["\\frac{\\sec a}{2}",18.3826,6.9512,3.44841],
  ["\\frac{\\csc x}{x}",18.57968,6.9512,3.44841],
  ["\\frac{\\ln x}{t}",14.98105,8.79842,3.44841],
  ["\\frac{\\log n}{n}",19.05284,9.32217,3.44841],
  ["\\frac{\\exp x}{y}",20.47414,7.47496,4.80951],
  ["\\frac{\\sinh t}{2}",21.05193,8.79842,3.44841],
  ["\\frac{\\cosh t}{x}",21.91304,8.79842,3.44841],
  ["\\frac{\\tanh x}{t}",24.24498,8.79842,3.44841],
  ["\\frac{\\arcsin x}{n}",28.81584,8.64566,3.44841],
  ["\\frac{\\arccos x}{y}",29.67696,6.9512,4.80951],
  ["\\frac{\\arctan x}{2}",30.49501,8.24287,3.44841],
  ["\\frac{\\coth x}{x}",23.38387,8.79842,3.44841],
  ["\\frac{\\sin\\theta}{t}",17.63867,8.79842,3.44841],
  ["\\frac{\\cos\\theta}{n}",18.49979,8.79842,3.44841],
  ["\\frac{\\sin^2 x}{y}",22.05196,10.17732,4.80951],
  ["\\frac{\\cos^2 x}{2}",22.91307,10.17732,3.44841],
  ["\\frac{\\tan^2 y}{x}",23.50314,10.70108,3.44841],
  ["\\frac{\\ln^2 x}{t}",18.88388,10.17732,3.44841],
  ["\\frac{\\log_2 n}{n}",22.95567,9.82217,3.44841],
  ["\\frac{\\sin x_i}{y}",21.31697,8.80832,4.80951],
  ["\\frac{\\cos x^2}{2}",22.91307,10.17732,3.44841],
  ["\\frac{\\sin x}{\\cos x}",19.01024,8.64566,3.44841],
  ["\\frac{\\sin^2\\theta}{\\cos^2\\theta}",22.40262,10.17732,3.44841],
  ["\\frac{\\sinh t}{\\cosh t}",21.91304,8.79842,3.44841],
  ["\\frac{\\ln x}{\\ln 2}",14.98105,8.79842,3.44841],
  ["\\frac{\\ln x}{\\log_2 n}",22.95567,8.79842,5.30951],
  ["\\frac{1}{\\sin^2 x}",22.05196,8.44843,3.5583],
  ["\\frac{1}{\\cos^2 x}",22.91307,8.44843,3.44841],
  ["\\frac{1}{\\ln^2 x}",18.88388,8.44843,3.71106],
  ["\\frac{1}{\\log_2 x}",22.54707,8.44843,5.30951],
  ["\\frac{\\sin x}{x}=y",36.74394,8.64566,3.44841],
  ["\\frac{\\exp x}{x^2}",20.47414,7.47496,3.44841],
  ["\\frac{\\sin x}{x+1}",18.14912,8.64566,4.28175],
  ["\\frac{\\sin x}{\\cos y}",18.78226,8.64566,4.80951],
  ["\\frac{\\log_2 n}{\\ln n}",22.95567,9.82217,3.44841],
  ["\\tfrac{\\sin x}{\\cos x}",19.01024,8.64566,3.44841]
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
console.log('Named functions and their scripts keep TeX dimensions above and below an inline fraction bar');
