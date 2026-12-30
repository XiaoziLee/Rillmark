import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// pdfTeX, TeX Live 2026, 10pt article with amsmath and amssymb.
// Measure \wd0, \ht0, \dp0 of \setbox0=\hbox{$\textstyle ...$} in points.
const rows=[
  ["\\frac{\\partial x}{\\partial t}",11.63576,8.79842,3.44841],
  ["\\frac{\\partial y}{\\partial x}",11.63576,9.32217,3.44841],
  ["\\frac{\\partial^2f}{\\partial x^2}",15.68794,10.70108,3.44841],
  ["\\frac{\\partial^ng}{\\partial z^n}",16.15747,9.63164,3.44841],
  ["\\frac{\\partial u}{\\partial v}",11.82909,8.79842,3.44841],
  ["\\frac{\\partial}{\\partial x}",11.63576,8.79842,3.44841],
  ["\\frac{\\partial^2}{\\partial y^2}",15.31061,10.17732,4.80951],
  ["\\frac{\\partial m}{\\partial t}",14.19714,8.79842,3.44841],
  ["\\frac{\\mathrm{d}y}{\\mathrm{d}x}",11.35141,9.32217,3.44841],
  ["\\frac{\\mathrm{d}x}{\\mathrm{d}t}",11.35141,8.79842,3.44841],
  ["\\frac{\\mathrm{d}^2x}{\\mathrm{d}t^2}",15.25424,10.17732,3.44841],
  ["\\frac{\\mathrm{d}^2}{\\mathrm{d}t^2}",13.74036,10.17732,3.44841],
  ["\\frac{\\mathrm{d}f}{\\mathrm{d}t}",11.50076,9.32217,3.44841],
  ["\\frac{\\mathrm{d}}{\\mathrm{d}t}",9.83752,8.79842,3.44841],
  ["\\frac{\\mathrm{d}^nf}{\\mathrm{d}x^n}",16.40475,9.63164,3.44841],
  ["\\frac{\\partial p}{\\partial t}=F",32.37605,9.32217,3.44841],
  ["\\frac{\\mathrm{d}x}{\\mathrm{d}t}=v",29.89064,8.79842,3.44841],
  ["\\frac{\\partial^2u}{\\partial t^2}",15.73192,10.17732,3.44841],
  ["\\frac{\\partial^3u}{\\partial y^3}",15.73192,10.17732,4.80951],
  ["\\frac{\\partial^2y}{\\partial x^2}",15.53859,10.70108,3.44841],
  ["\\frac{\\mathrm{d}^3y}{\\mathrm{d}t^3}",15.02626,10.70108,3.44841],
  ["\\frac{\\partial f}{\\partial x}",11.78511,9.32217,3.44841],
  ["\\frac{\\partial f}{\\partial y}",11.78511,9.32217,4.80951],
  ["\\frac{\\partial T}{\\partial t}",12.90068,8.79842,3.44841]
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
console.log('Partial derivatives and upright differentials preserve their TeX widths and cramped powers');
