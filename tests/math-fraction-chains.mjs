import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// pdfTeX 10pt, amsmath and amssymb. Recreate the reference boxes with
// python3 tests/bench/verify-fractions.py. The last two numbers measure
// the separate distances above and below the surrounding text baseline.
const rows=[
  ["\\frac{\\partial^2 f}{\\partial x \\partial y}",20.64354,10.70108,4.80951],
  ["\\frac{\\partial^2 u}{\\partial x\\partial z}",20.44447,10.17732,3.44841],
  ["\\frac{\\partial^2}{\\partial y\\partial x}",20.64354,10.17732,4.80951],
  ["\\frac{\\partial^3 u}{\\partial x^2\\partial y}",24.54637,10.17732,4.80951],
  ["\\frac{\\partial^3 f}{\\partial x\\partial y\\partial z}",29.45226,10.70108,4.80951],
  ["\\frac{\\partial^2 h}{\\partial s\\partial t}",18.59723,10.17732,3.44841],
  ["\\frac{\\mathrm{d}^2 f}{\\mathrm{d}x\\mathrm{d}y}",20.07484,10.70108,4.80951],
  ["\\frac{2\\pi r}{T}",15.24185,8.44843,3.44841],
  ["\\frac{1}{2\\pi r}",15.24185,8.44843,3.44841],
  ["\\frac{4\\pi r^2}{3}",19.14468,10.17732,3.44841],
  ["\\frac{2\\pi r h}{T}",19.9236,8.79842,3.44841],
  ["\\frac{abc}{xyz}",15.34915,8.79842,4.80951],
  ["\\frac{a_i b_j c_k}{x^2 y^2 z^2}",27.05765,9.93329,4.80951],
  ["\\frac{x^2 y z}{2 a b}",19.25198,10.70108,3.44841],
  ["\\frac{dfg}{dx}",14.10773,9.32217,3.44841],
  ["\\frac{dYdZ}{dxdj}",23.08759,8.79842,4.80951],
  ["\\frac{2\\pi}{\\lambda T v}",17.19391,8.44843,3.44841],
  ["\\frac{x_1 x_2 x_3 x_4}{a^2 b^2}",36.15024,7.11386,3.44841],
  ["\\frac{m_1 m_2 G}{r^2}",30.62387,8.88332,3.44841],
  ["\\frac{\\alpha\\beta\\gamma}{2\\pi r}",17.12396,9.32217,3.44841],
  ["\\frac{\\partial^4 f}{\\partial w\\partial x\\partial y\\partial z}",40.1267,10.70108,4.80951],
  ["\\frac{3 x y^2}{2 a^3 b}",19.13043,10.70108,3.44841],
  ["\\frac{\\partial^2 T}{\\partial r \\partial t}=Q",39.98993,10.17732,3.44841],
  ["\\frac{\\Delta x\\Delta y}{\\Delta t^2}",24.38042,9.24442,3.44841]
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
console.log('Mixed partials and multi-factor inline fractions retain TeX widths and baseline extents');
