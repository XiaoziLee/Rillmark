import {radicalInk} from './helpers/radical-ink.mjs';
import {crampedExponentRise} from './helpers/radical-exponents.mjs';
import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// pdfTeX 10pt, amsmath and amssymb. Recreate the reference boxes with
// python3 tests/bench/verify-fractions.py. The last two numbers measure
// the separate distances above and below the surrounding text baseline.
const rows=[
  ["\\frac{\\sqrt{x^2+y^2}}{2}",33.51941,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{x^2+y^2}}",33.51941,8.44843,8.49994],
  ["\\frac{\\sqrt{y^2}}{a}",18.94293,13.49994,3.44841],
  ["\\frac{\\sqrt{g^2+f^2}}{2}",33.51447,13.49994,3.44841],
  ["\\frac{\\sqrt{x^2+y^2+z^2}}{\\sqrt{a^2+b^2}}",47.66884,13.49994,5.43994],
  ["\\frac{a}{\\sqrt{x^2+y^2}}",33.51941,6.9512,8.49994],
  ["\\frac{\\sqrt{y^2+z^2}}{2}",33.09236,13.49994,3.44841],
  ["\\frac{a}{\\sqrt{y^2+z^2}}",33.09236,6.9512,8.49994],
  ["\\frac{\\sqrt{y^3+1}}{2}",29.06798,13.49994,3.44841],
  ["\\frac{a}{\\sqrt{y^3+1}}",29.06798,6.9512,8.49994],
  ["\\frac{\\sqrt{1-y^2}}{2}",29.17908,13.49994,3.44841],
  ["\\frac{a}{\\sqrt{1-y^2}}",29.17908,6.9512,8.49994],
  ["\\frac{\\sqrt{g^2}}{2}",18.78864,13.49994,3.44841],
  ["\\frac{a}{\\sqrt{g^2}}",18.78864,6.9512,8.49994],
  ["\\frac{\\sqrt{p^2+q^2}}{2}",32.71661,13.49994,3.44841],
  ["\\frac{a}{\\sqrt{p^2+q^2}}",32.71661,6.9512,8.49994],
  ["\\frac{\\sqrt{g^2-h^2}}{2}",33.62323,13.49994,3.44841],
  ["\\frac{a}{\\sqrt{g^2-h^2}}",33.62323,6.9512,8.49994],
  ["\\frac{\\sqrt{y^2-4ac}}{2}",37.09047,13.49994,3.44841],
  ["\\frac{a}{\\sqrt{y^2-4ac}}",37.09047,6.9512,8.49994],
  ["\\frac{\\sqrt{x^2+y^2+z^2}}{2}",47.66884,13.49994,3.44841],
  ["\\frac{a}{\\sqrt{x^2+y^2+z^2}}",47.66884,6.9512,8.49994],
  ["\\frac{\\sqrt{j^2+1}}{2}",28.4748,13.49994,3.44841],
  ["\\frac{a}{\\sqrt{j^2+1}}",28.4748,6.9512,8.49994],
  ["\\frac{\\sqrt{x^2+y^2}}{\\sqrt{p^2+q^2}}",33.51941,13.49994,8.49994],
  ["\\frac{-y\\pm\\sqrt{y^2-4ac}}{2a}",53.89725,13.49994,3.44841],
  ["\\frac{\\sqrt{x^2+y^2}-1}{a+b}",43.75555,13.49994,4.28175],
  ["\\frac{1+\\sqrt{x^2+y^2}}{2a}",43.64445,13.49994,3.44841],
  ["\\frac{1}{1+\\sqrt{x^2+y^2}}",43.64445,8.44843,8.49994],
  ["\\frac{\\sqrt{ab}}{\\sqrt{g^2+1}}",28.91368,10.59032,8.49994]
];
await test(async(p,k,f,q)=>{
  const peak=[0,0,0],failures=new Map();
  await mixedMath(p,q,rows,(actual,ref,why)=>{
    // The surrounding lines absorb the additional height and depth
    // only when the formula exceeds the normal line box.
    const before=Math.max(0,ref.above-11.8)*actual.unit;
    const after=Math.max(0,ref.below-4.7)*actual.unit;
    assert.ok(Math.abs(actual.before-actual.line-before)<1,why);
    assert.ok(Math.abs(actual.after-actual.line-after)<1,why);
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
  const ink=await radicalInk(q,'tall-surds',420);
  assert.equal(ink.length,rows.length);
  for(const [i,paint] of ink.entries()){
    const {top,low,bar,num,den,axis}=paint;
    const [tex,,height,depth]=rows[i],why=JSON.stringify({tex,paint});
    const [above,below]=tex.split('}{');
    assert.ok(Math.abs(axis-2.5)<.1&&bar[0]<bar[1],why);
    assert.ok(num[0]<num[1]&&num[1]+1<bar[0]&&bar[1]+1<den[0]&&den[0]<den[1],why);
    if(above.includes('\\sqrt'))assert.ok(top[0]!=null&&top[1]+1<num[0],why);
    if(below.includes('\\sqrt'))assert.ok(low[0]>bar[1]+1&&low[1]+1<den[0],why);
    // At 60px, the ink bounds can round by one pixel at each edge.
    // The tall sign has one 0.4pt rule of whitespace above the bar.
    if(height>12)assert.ok(Math.abs(paint.above+.4-height)<2/6,why);
    if(depth>7)assert.ok(Math.abs(paint.below-depth)<2/6,why);
  }
  await crampedExponentRise(q,'#paper .rm-script-root msup',rows);
  if(process.env.RILLMARK_MATH_METRICS)console.log('Maximum errors in pt',peak,'failed formulas',failures.size);
  assert.equal(failures.size,0,JSON.stringify([...failures]));
});
console.log('Large fraction radicals leave room for descenders and preserve the 7pt radicand and 5pt powers');
