import {crampedExponentRise} from './helpers/radical-exponents.mjs';
import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';
import {radicalInk} from './helpers/radical-ink.mjs';

// TeX Live 2026, 10pt article + amsmath. Record width, height and depth
// of \setbox0=\hbox{$\textstyle ...$}. The script signs come from cmsy7.
const rows=[
  ["\\frac{1}{\\sqrt{2}}",12.9556,8.44843,5.43994],
  ["\\frac{1}{\\sqrt{x}}",13.5042,8.44843,5.43994],
  ["\\frac{1}{\\sqrt{y}}",13.27621,8.44843,5.73953],
  ["\\frac{1}{\\sqrt{a}}",13.30711,8.44843,5.43994],
  ["\\frac{1}{\\sqrt{b}}",12.48613,8.44843,5.43994],
  ["\\frac{1}{\\sqrt{n}}",13.9128,8.44843,5.43994],
  ["\\frac{1}{\\sqrt{f}}",13.65355,8.44843,5.43994],
  ["\\frac{1}{\\sqrt{A}}",14.98338,8.44843,5.43994],
  ["\\frac{\\sqrt{2}}{2}",12.9556,10.43994,3.44841],
  ["\\frac{\\sqrt{x}}{x}",13.5042,10.43994,3.44841],
  ["\\frac{\\sqrt{x}}{y}",13.5042,10.43994,4.80951],
  ["\\frac{\\sqrt{a}}{b}",13.30711,10.43994,3.44841],
  ["\\frac{\\sqrt{y}}{2}",13.27621,10.43994,3.44841],
  ["\\frac{\\sqrt{f}}{1}",13.65355,10.43994,3.44841],
  ["\\frac{\\sqrt{b}}{1}",12.48613,10.59032,3.44841],
  ["\\frac{\\sqrt{a}}{\\sqrt{b}}",13.30711,10.43994,5.43994],
  ["\\frac{\\sqrt{x}}{\\sqrt{y}}",13.5042,10.43994,5.73953],
  ["\\frac{\\sqrt{2}}{\\sqrt{3}}",12.9556,10.43994,5.43994],
  ["\\frac{\\sqrt{T}}{\\sqrt{A}}",14.98338,10.55144,5.43994],
  ["\\frac{1}{\\sqrt{1+x^2}}",27.53207,8.44843,5.43994],
  ["\\frac{1}{\\sqrt{1-x^2}}",27.64317,8.44843,5.43994],
  ["\\frac{x}{\\sqrt{x^2+1}}",27.53207,6.9512,5.43994],
  ["\\frac{1}{\\sqrt{1-t^2}}",26.12929,8.44843,5.43994],
  ["\\frac{\\sqrt{a^2+b^2}}{2}",30.76836,10.43994,3.44841],
  ["\\frac{\\sqrt{1+x^2}}{\\sqrt{1-x^2}}",27.64317,10.43994,5.43994],
  ["\\frac{1}{\\sqrt{x+1}}",23.62924,8.44843,5.43994],
  ["\\frac{1}{\\sqrt{a+b}}",22.96269,8.44843,5.43994],
  ["\\frac{1}{\\sqrt{n-1}}",24.14894,8.44843,5.43994],
  ["\\frac{1}{\\sqrt{a^2-b^2}}",30.87946,8.44843,5.43994],
  ["\\frac{1}{\\sqrt{x^2}}",17.40703,8.44843,5.43994],
  ["\\frac{\\sqrt{x^2}}{2}",17.40703,10.77087,3.44841],
  ["\\frac{1}{\\sqrt{1+n^2}}",27.94067,8.44843,5.43994],
  ["\\frac{1}{\\sqrt{1-x^3}}",27.64317,8.44843,5.43994],
  ["\\frac{1}{\\sqrt{a^2+x^2}}",31.78642,8.44843,5.43994],
  ["\\frac{1}{\\sqrt{1+x}}",23.62924,8.44843,5.43994],
  ["\\frac{\\sqrt{x+1}}{\\sqrt{x-1}}",23.74034,10.43994,5.43994],
  ["\\frac{\\sqrt{2+3}}{2}",23.08064,10.43994,3.44841],
  ["\\frac{\\sqrt{x}}{\\sqrt{1+x^2}}",27.53207,10.43994,5.43994],
  ["\\frac{1}{\\sqrt{n^2-1}}",28.05177,8.44843,5.43994]
];

await test(async(p,k,f,q)=>{
  const geometry=[];
  await mixedMath(p,q,rows,(actual,ref,message)=>{
    const before=Math.max(0,ref.above-11.8)*actual.unit;
    const after=Math.max(0,ref.below-4.7)*actual.unit;
    geometry.push([Math.abs(actual.width-ref.width),Math.abs(actual.above-ref.above),
      Math.abs(actual.below-ref.below),Math.abs(actual.before-actual.line-before),
      Math.abs(actual.after-actual.line-after)]);
    const [width,above,below,beforeError,afterError]=geometry.at(-1);
    assert.ok(width<.04,message);
    if(process.env.RILLMARK_ENGINE!=='firefox')assert.ok(above<.04&&below<.04,message);
    assert.ok(beforeError<1&&afterError<1,message);
  });
  const ink=await radicalInk(q,'surd-proof');
  assert.equal(ink.length,rows.length);
  const errors=[];
  for(const [i,paint] of ink.entries()){
    const {top,low,bar,num,den,above,below,axis}=paint;
    const [tex,,height,depth]=rows[i];
    const why=JSON.stringify({tex,paint});
    assert.ok(Math.abs(axis-2.5)<.1&&bar[0]<bar[1],why);
    assert.ok(num[0]<num[1]&&num[1]+1<bar[0]&&bar[1]+1<den[0]&&den[0]<den[1],why);
    if(tex.startsWith('\\frac{\\sqrt')){
      assert.ok(top[0]!=null&&top[1]+1<num[0],why);
      // A script radical has one .34pt rule of space over the bar.
      errors.push(Math.abs(above+.34-height));
      assert.ok(errors.at(-1)<.25,why);
    }else assert.ok(top[0]==null,why);
    if(tex.includes('}{\\sqrt')){
      assert.ok(low[0]>bar[1]+1&&low[1]+1<den[0],why);
      errors.push(Math.abs(below-depth));
      assert.ok(errors.at(-1)<.25,why);
    }else assert.ok(low[0]==null,why);
  }
  await crampedExponentRise(q,'#paper .rm-script-root msup',rows);
  if(process.env.RILLMARK_MATH_METRICS)console.log('Largest width and ink differences (pt)',
    Math.max(...geometry.map(v=>v[0])),Math.max(...errors));
});
console.log('Numerator and denominator square roots preserve script baselines in prose and exported HTML');
