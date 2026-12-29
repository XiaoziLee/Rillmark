import {crampedExponentRise} from './helpers/radical-exponents.mjs';
import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';
import {radicalInk} from './helpers/radical-ink.mjs';

// TeX Live 2026, 10pt article + amsmath. Record width, height and depth
// of \setbox0=\hbox{$\textstyle ...$}. Every root uses cmex10 p or q.
const rows=[
  ["\\sqrt{\\frac{1}{2}}",16.38614,12.35005,6.0501],
  ["\\sqrt{\\frac{2}{3}}",16.38614,12.35005,6.0501],
  ["\\sqrt{\\frac{1}{x}}",16.93474,12.35005,6.0501],
  ["\\sqrt{\\frac{x}{2}}",16.93474,8.60141,3.79868],
  ["\\sqrt{\\frac{1}{n}}",17.34334,12.35005,6.0501],
  ["\\sqrt{\\frac{a}{b}}",16.73766,8.60141,3.79868],
  ["\\sqrt{\\frac{b}{a}}",16.73766,12.52504,5.8751],
  ["\\sqrt{\\frac{x}{y}}",16.93474,10.92088,7.47926],
  ["\\sqrt{\\frac{y}{x}}",16.93474,8.86328,3.5368],
  ["\\sqrt{\\frac{b}{y}}",16.70676,11.8445,6.55565],
  ["\\sqrt{\\frac{f}{g}}",17.08409,12.10637,6.29378],
  ["\\sqrt{\\frac{n}{m}}",19.49612,8.60141,3.79868],
  ["\\sqrt{\\frac{A}{B}}",18.783,12.48616,5.91399],
  ["\\sqrt{\\frac{2}{n}}",17.34334,12.35005,6.0501],
  ["\\sqrt{\\frac{2}{y}}",16.70676,11.6695,6.73065],
  ["\\sqrt{\\frac{p}{q}}",16.52235,11.18277,7.21738],
  ["\\sqrt{\\frac{j}{i}}",16.11357,12.67233,5.72781],
  ["\\sqrt{1+\\frac{1}{2}}",33.60829,12.35005,6.0501],
  ["\\sqrt{1-\\frac{a}{b}}",33.95981,8.60141,3.79868],
  ["\\sqrt{1+\\frac{x}{2}}",34.15689,8.60141,3.79868],
  ["\\sqrt{\\frac{x}{2}+1}",34.15689,8.60141,3.79868],
  ["\\sqrt{\\frac{x^2+y^2}{2}}",35.18607,12.96747,5.43268],
  ["\\sqrt{\\frac{x^2}{y^2}}",20.83757,12.02504,6.3751],
  ["\\sqrt{\\frac{1+x}{1-x}}",27.17088,11.93338,6.46677],
  ["\\sqrt{\\frac{a+b}{c+d}}",26.39323,12.10837,6.29178],
  ["\\sqrt{\\frac{a^2+b^2}{c^2+d^2}}",34.1989,12.28893,6.11122],
  ["\\sqrt{\\frac{a+x^2}{n}}",31.31413,12.7056,5.69455],
  ["\\sqrt{\\frac{x^2}{1+x^2}}",30.96262,12.28893,6.11122],
  ["\\sqrt{\\frac{a+b}{2}}",26.39323,12.52504,5.8751],
  ["\\sqrt{\\frac{x+1}{2}}",27.05978,12.35005,6.0501],
  ["\\sqrt{\\frac{1-x^2}{2}}",31.07372,12.7056,5.69455],
  ["\\sqrt{\\frac{x}{x+1}}",27.05978,11.18477,7.21538],
  ["\\sqrt{\\frac{1}{x^2}}",20.83757,12.35005,6.0501],
  ["\\sqrt{\\frac{x^3}{2}}",20.83757,12.7056,5.69455],
  ["\\sqrt{\\frac{2}{y^2}}",20.60959,11.6695,6.73065],
  ["\\sqrt{\\frac{1+x^2}{1-x^2}}",31.07372,12.28893,6.11122],
  ["\\sqrt{\\frac{1}{1+x^2}}",30.96262,11.93338,6.46677],
  ["\\sqrt{\\frac{x}{1+x^2}}",30.96262,11.18477,7.21538],
  ["\\sqrt{\\frac{1-x}{1+x}}",27.17088,11.93338,6.46677],
  ["\\sqrt{\\frac{a}{b+c}}",25.62933,11.18477,7.21538],
  ["\\sqrt{\\frac{a^2}{b^2}}",20.64049,12.7056,5.69455],
  ["\\sqrt{\\frac{1}{n+1}}",27.46838,11.93338,6.46677],
  ["\\sqrt{\\frac{p+q}{q-p}}",26.6887,11.8425,6.55765],
  ["\\sqrt{\\frac{A+B}{C-D}}",31.62978,12.06949,6.33066],
  ["\\sqrt{\\frac{2+x}{2-x}}",27.17088,11.93338,6.46677]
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
    assert.ok(width<.1,message);
    if(process.env.RILLMARK_ENGINE!=='firefox')assert.ok(above<.03&&below<.03,message);
    assert.ok(beforeError<1&&afterError<1,message);
  });

  const ink=await radicalInk(q,'root-proof');
  assert.equal(ink.length,rows.length);
  const errors=[];
  for(const [i,paint] of ink.entries()){
    const {top,bar,num,den,above,below,axis}=paint;
    const [tex,,height,depth]=rows[i];
    const why=JSON.stringify({tex,paint});
    // The top .4pt of the TeX box is white space over the radical bar.
    errors.push(Math.abs(above+.4-height),Math.abs(below-depth));
    assert.ok(errors.at(-2)<.26&&errors.at(-1)<.2,why);
    assert.ok(Math.abs(axis-2.5)<.1,why);
    assert.ok(top[0]<top[1]&&bar[0]<bar[1],why);
    assert.ok(top[1]+1<num[0]&&num[1]+1<bar[0]&&bar[1]+1<den[0],why);
    assert.ok(num[0]<num[1]&&den[0]<den[1],why);
  }
  await crampedExponentRise(q,'#paper .rm-ratio-root msup',rows);
  if(process.env.RILLMARK_MATH_METRICS)console.log('Largest width and ink differences (pt)',
    Math.max(...geometry.map(v=>v[0])),Math.max(...errors));
});
console.log('Text-style roots split the available space around a visible fraction in prose and exported HTML');
