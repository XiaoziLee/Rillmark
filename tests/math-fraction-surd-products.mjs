import {radicalInk} from './helpers/radical-ink.mjs';
import {crampedExponentRise} from './helpers/radical-exponents.mjs';
import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// pdfTeX 10pt, amsmath and amssymb. Recreate the reference boxes with
// python3 tests/bench/verify-fractions.py. The last two numbers measure
// the separate distances above and below the surrounding text baseline.
const rows=[
  ["\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}",50.55319,10.43994,3.44841],
  ["\\frac{-b+\\sqrt{b^2-4ac}}{2a}",50.4421,10.43994,3.44841],
  ["\\frac{-b-\\sqrt{b^2-4ac}}{2a}",50.55319,10.43994,3.44841],
  ["\\frac{b+\\sqrt{b^2-4ac}}{2a}",44.19208,10.43994,3.44841],
  ["\\frac{\\sqrt{b^2-4ac}}{2a}",34.5365,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{b^2-4ac}}",34.5365,8.44843,5.43994],
  ["\\frac{\\sqrt{b^2+4ac}}{2a}",34.4254,10.43994,3.44841],
  ["\\tfrac{-h\\pm\\sqrt{h^2-4ab}}{2a}",52.82628,10.43994,3.44841],
  ["\\frac{1+\\sqrt{5}}{2}",23.08064,10.43994,3.44841],
  ["\\frac{1-\\sqrt{5}}{2}",23.19174,10.43994,3.44841],
  ["\\frac{\\sqrt{5}-1}{2}",23.19174,10.43994,3.44841],
  ["\\frac{\\sqrt{2}+\\sqrt{3}}{2}",29.65012,10.43994,3.44841],
  ["\\frac{\\sqrt{2}-\\sqrt{3}}{\\sqrt{2}+\\sqrt{3}}",29.76122,10.43994,5.43994],
  ["\\frac{1}{1+\\sqrt{2}}",23.08064,8.44843,5.43994],
  ["\\frac{2\\sqrt{x}}{3}",17.49033,10.43994,3.44841],
  ["\\frac{a\\sqrt{2}}{2}",17.29324,10.43994,3.44841],
  ["\\frac{2a}{\\sqrt{ab}}",16.82378,8.44843,5.43994],
  ["\\frac{1}{\\sqrt{2ab}}",20.8099,8.44843,5.43994],
  ["\\frac{\\sqrt{ab}}{a+b}",16.82378,10.59032,4.28175],
  ["\\frac{\\sqrt{1+4ab}}{2b}",30.93495,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{1-4x}}",27.72647,8.44843,5.43994],
  ["\\frac{1-\\sqrt{1-4x}}{2x}",37.96262,10.43994,3.44841],
  ["\\frac{1+\\sqrt{1+x^2}}{x}",37.65712,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{1+x+2}}",33.75429,8.44843,5.43994],
  ["\\frac{x_i}{\\sqrt{a}}",13.30711,7.11386,5.43994],
  ["\\frac{\\sqrt{x}}{1+y}",16.83179,10.43994,4.80951],
  ["\\frac{\\sqrt{2x^2+1}}{\\sqrt{3x^2+2}}",31.5182,10.43994,5.43994],
  ["\\frac{\\sqrt{2x^2+3x+1}}{2}",46.17798,10.43994,3.44841],
  ["\\frac{\\sqrt{12}}{5}",16.94173,10.43994,3.44841],
  ["\\frac{\\sqrt{1.25}}{2}",23.30286,10.43994,3.44841],
  ["\\frac{2}{\\sqrt{10x}}",21.47646,8.44843,5.43994],
  ["\\frac{1}{\\sqrt{1+0.5x}}",33.9765,8.44843,5.43994],
  ["\\frac{dy}{\\sqrt{dx}}",17.66707,9.32217,5.43994],
  ["\\frac{x_i}{\\sqrt{2}}",12.9556,7.11386,5.43994],
  ["\\frac{\\sqrt{df}}{a}",16.52475,10.43994,3.44841],
  ["\\frac{\\sqrt{dY}}{a}",19.98586,10.59032,3.44841]
];
await test(async(p,k,f,q)=>{
  const peak=[0,0,0],failures=new Map();
  await mixedMath(p,q,rows,(actual,ref)=>{
    for(const [i,key] of ['width','above','below'].entries()){
      const diff=Math.abs(actual[key]-ref[key]);
      peak[i]=Math.max(peak[i],diff);
      // Gecko's fraction rule is at least one CSS pixel. Below 25px
      // math size, each side can gain half of the extra thickness.
      const extra=i&&actual[key]>ref[key]&&process.env.RILLMARK_ENGINE==='firefox'?
        Math.max(0,1/actual.unit-.4)/2:0;
      if(diff>.04+extra)failures.set(ref.tex,[key,actual[key],ref[key]]);
    }
  },':scope > mfrac');
  const ink=await radicalInk(q,'surd-products',336);
  assert.equal(ink.length,rows.length);
  for(const [i,paint] of ink.entries()){
    const {top,low,bar,num,den,axis}=paint;
    const [tex]=rows[i],why=JSON.stringify({tex,paint});
    const [above,below]=tex.split('}{');
    assert.ok(Math.abs(axis-2.5)<.1&&bar[0]<bar[1],why);
    assert.ok(num[0]<num[1]&&num[1]+1<bar[0]&&bar[1]+1<den[0]&&den[0]<den[1],why);
    if(above.includes('\\sqrt'))assert.ok(top[0]!=null&&top[1]+1<num[0],why);
    if(below.includes('\\sqrt'))assert.ok(low[0]>bar[1]+1&&low[1]+1<den[0],why);
  }
  await crampedExponentRise(q,'#paper .rm-script-root msup',rows);
  if(process.env.RILLMARK_MATH_METRICS)console.log('Maximum errors in pt',peak,'failed formulas',failures.size);
  assert.equal(failures.size,0,JSON.stringify([...failures]));
});
console.log('Inline quadratic solutions, products and sums of radicals track pdfTeX in prose and HTML');
