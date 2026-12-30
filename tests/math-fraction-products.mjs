import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// pdfTeX, TeX Live 2026, 10pt article with amsmath and amssymb.
// Measure \wd0, \ht0, \dp0 of \setbox0=\hbox{$\textstyle ...$} in points.
const rows=[
  ["\\frac{dy}{dx}",11.0976,9.32217,3.44841],
  ["\\frac{df}{dx}",11.0976,9.32217,3.44841],
  ["\\frac{dx}{dt}",11.0976,8.79842,3.44841],
  ["\\frac{dr}{dT}",12.36252,8.79842,3.44841],
  ["\\frac{ds}{dt}",10.33719,8.79842,3.44841],
  ["\\frac{d^2y}{dx^2}",15.00043,10.70108,3.44841],
  ["\\frac{d^2x}{dt^2}",15.00043,10.17732,3.44841],
  ["\\frac{d^3f}{dx^3}",15.14978,10.70108,3.44841],
  ["\\frac{d^nf}{dx^n}",16.15094,9.63164,3.44841],
  ["\\frac{d^2}{dt^2}",13.48654,10.17732,3.44841],
  ["\\frac{2x}{3y}",10.92085,8.44843,4.80951],
  ["\\frac{xy}{ab}",11.24147,7.47496,3.44841],
  ["\\frac{1}{2a}",10.72377,8.44843,3.44841],
  ["\\frac{2a}{b}",10.72377,8.44843,3.44841],
  ["\\frac{5y}{x}",10.69287,8.97218,3.44841],
  ["\\frac{3x^2}{4y^2}",14.82368,10.17732,4.80951],
  ["\\frac{xy^2}{2}",15.1443,10.70108,3.44841],
  ["\\frac{2x_i}{3y_j}",14.17757,8.61108,5.42062],
  ["\\frac{x^2y}{z}",15.1443,10.70108,3.44841],
  ["\\frac{ab}{cd}",10.2543,8.79842,3.44841],
  ["\\frac{Gm}{r^2}",15.72209,8.72066,3.44841],
  ["\\frac{x_i^2y}{z}",15.1443,11.33997,3.44841],
  ["\\frac{d^2u}{dt^2}",15.19376,10.17732,3.44841],
  ["\\frac{du}{dv}",11.29092,8.79842,3.44841],
  ["\\frac{ds}{dT}",12.36252,8.79842,3.44841],
  ["\\frac{d^3s}{dt^3}",14.24002,10.17732,3.44841],
  ["\\frac{dx}{dy}",11.0976,8.79842,4.80951],
  ["\\frac{d^nr}{dt^n}",15.39511,9.10788,3.44841],
  ["\\frac{d^2f}{dx^2}",15.14978,10.70108,3.44841],
  ["\\frac{2x}{3}",10.92085,8.44843,3.44841],
  ["\\frac{ab}{x+y}",17.38039,8.79842,4.80951],
  ["\\frac{1+x}{2y}",17.05977,8.44843,4.80951],
  ["\\frac{dy}{dx}=0",29.43083,9.32217,3.44841],
  ["\\frac{dy}{dx}+\\frac{dz}{dt}",33.99028,9.32217,3.44841],
  ["\\tfrac{dy}{dx}",11.0976,9.32217,3.44841],
  ["\\frac{Qp}{Ff}",13.23203,9.24442,4.80951],
  ["\\frac{x_iv}{u_jw}",16.83731,7.11386,5.42062],
  ["\\frac{ax^2}{by^3}",15.1752,10.17732,4.80951],
  ["\\frac{2v_0}{a}",14.28899,8.61108,3.44841],
  ["\\frac{df}{dt}",9.95528,9.32217,3.44841],
  ["\\frac{df^2}{dt}",13.85811,10.70108,3.44841],
  ["\\frac{df_i}{dt}",12.3384,9.32217,3.44841],
  ["\\frac{dY}{1}",13.41638,8.79842,3.44841],
  ["\\frac{dZ}{1}",12.0712,8.79842,3.44841],
  ["\\frac{dj}{1}",9.41531,9.32217,3.44841],
  ["\\frac{dj}{df}",9.95528,9.32217,4.80951],
  ["\\frac{1}{df}",9.95528,8.44843,4.80951],
  ["\\frac{1}{df^2}",13.85811,8.44843,4.80951]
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
  if(process.env.RILLMARK_MATH_METRICS)console.log('Maximum errors in pt',peak);
  assert.equal(failures.size,0,JSON.stringify([...failures]));
});
console.log('Inline products preserve differential kerns and script styles on both sides of the fraction rule');
