import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// pdfTeX, TeX Live 2026, 10pt article with amsmath and amssymb.
// Measure \wd0, \ht0, \dp0 of \setbox0=\hbox{$\textstyle ...$} in points.
const rows=[
  ["\\frac{dx}{dt}=v",29.63683,8.79842,3.44841],
  ["\\frac{dy}{dx}=f",30.40308,9.32217,3.44841],
  ["\\frac{dy}{dx}=g",29.55928,9.32217,3.44841],
  ["\\frac{dx}{dt}=V",32.48637,8.79842,3.44841],
  ["\\frac{dp}{dt}=F",31.83789,9.32217,3.44841],
  ["\\frac{ds}{dt}=s",28.35791,8.79842,3.44841],
  ["\\frac{df}{dt}=a",28.57439,9.32217,3.44841],
  ["\\frac{dy}{dx}=y",29.69241,9.32217,3.44841],
  ["\\frac{d^2s}{dt^2}=a",32.85913,10.17732,3.44841],
  ["\\frac{d^2x}{dt^2}=T",35.5663,10.17732,3.44841],
  ["\\frac{dx}{dt}=\\gamma",30.16367,8.79842,3.44841],
  ["\\frac{dv}{dt}=\\alpha",30.58131,8.79842,3.44841],
  ["\\frac{1}{t}=f",25.6916,8.44843,3.44841],
  ["\\frac{u}{v}=F",28.28073,6.9512,3.44841],
  ["\\frac{x^2}{t}=v",29.37679,10.17732,3.44841],
  ["v=\\frac{dx}{dt}",29.63683,8.79842,3.44841],
  ["F=\\frac{dp}{dt}",31.83789,9.32217,3.44841],
  ["y=\\frac{dy}{dx}",29.69241,9.32217,3.44841],
  ["f=\\frac{1}{t}",25.6916,8.44843,3.44841],
  ["\\gamma=\\frac{dy}{dx}",30.16367,9.32217,3.44841],
  ["t=\\frac{x}{v}",23.87906,6.9512,3.44841],
  ["\\frac{dy}{dx}+v",28.52574,9.32217,3.44841],
  ["\\frac{df}{dt}-F",29.99687,9.32217,3.44841]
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
console.log('Slanted variables keep the full TeX advance on either side of inline ratios');
