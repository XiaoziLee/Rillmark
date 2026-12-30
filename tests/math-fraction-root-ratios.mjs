import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import {radicalInk} from './helpers/radical-ink.mjs';
import {checkFractionPairs} from './helpers/fraction-pairs.mjs';

// pdfTeX textstyle, 10pt. Both sides of the rule are cramped.
// Descending labels can push the sign from the 18pt to the 24pt size.
const rows=[
  ["\\sqrt{\\frac{x_i}{n}}",20.10258,8.68274,3.71735],
  ["\\sqrt{\\frac{1}{x_i}}",20.10258,11.85005,6.5501],
  ["\\sqrt{\\frac{y_j}{n}}",20.19145,12.16887,6.23128],
  ["\\sqrt{\\frac{1}{y_j}}",20.19145,11.36394,7.03621],
  ["\\sqrt{\\frac{x_1+x_2}{n}}",35.41405,12.3425,6.05765],
  ["\\sqrt{\\frac{1}{x_1+x_2}}",35.41405,11.85005,6.5501],
  ["\\sqrt{\\frac{x_i+y_j}{n}}",34.03294,12.8286,5.57155],
  ["\\sqrt{\\frac{1}{x_i+y_j}}",34.03294,11.36394,7.03621],
  ["\\sqrt{\\frac{x_{i+1}+x_i}{n}}",42.48589,12.75917,5.64098],
  ["\\sqrt{\\frac{1}{x_{i+1}+x_i}}",42.48589,11.43336,6.96678],
  ["\\sqrt{\\frac{x_i^2}{n}}",20.83757,13.63306,4.76709],
  ["\\sqrt{\\frac{1}{x_i^2}}",20.83757,11.06703,7.33311],
  ["\\sqrt{\\frac{x_i^2+y_i^2}{n}}",35.18607,13.63306,4.76709],
  ["\\sqrt{\\frac{1}{x_i^2+y_i^2}}",35.18607,11.06703,7.33311],
  ["\\sqrt{\\frac{x_1^2+x_2^2}{n}}",35.41405,13.578,4.82214],
  ["\\sqrt{\\frac{1}{x_1^2+x_2^2}}",35.41405,11.12209,7.27806],
  ["\\sqrt{\\frac{x_i^2-y_j^2}{n}}",35.29716,14.11917,4.28098],
  ["\\sqrt{\\frac{1}{x_i^2-y_j^2}}",35.29716,10.58092,7.81923],
  ["\\sqrt{\\frac{x^2+y_2^2}{n}}",35.18607,13.578,4.82214],
  ["\\sqrt{\\frac{1}{x^2+y_2^2}}",35.18607,11.12209,7.27806],
  ["\\sqrt{\\frac{x^n}{n}}",21.83873,12.17087,6.22928],
  ["\\sqrt{\\frac{1}{x^n}}",21.83873,12.35005,6.0501],
  ["\\sqrt{\\frac{x^{12}}{n}}",24.2404,12.7056,5.69455],
  ["\\sqrt{\\frac{1}{x^{12}}}",24.2404,12.35005,6.0501],
  ["\\sqrt{\\frac{x^2+y^n}{n}}",36.18723,12.96747,5.43268],
  ["\\sqrt{\\frac{1}{x^2+y^n}}",36.18723,11.6695,6.73065],
  ["\\sqrt{\\frac{x^{n+1}}{n}}",30.38054,12.76117,5.63898],
  ["\\sqrt{\\frac{1}{x^{n+1}}}",30.38054,12.35005,6.0501],
  ["\\sqrt{\\frac{f_i}{n}}",19.46721,12.78693,5.61322],
  ["\\sqrt{\\frac{1}{f_i}}",19.46721,11.6695,6.73065],
  ["\\sqrt{\\frac{f_j^2}{n}}",20.98692,14.11917,4.28098],
  ["\\sqrt{\\frac{1}{f_j^2}}",20.98692,10.58092,7.81923],
  ["\\sqrt{\\frac{x_{12}}{n}}",24.2404,8.68274,3.71735],
  ["\\sqrt{\\frac{1}{x_{12}}}",24.2404,11.85005,6.5501],
  ["\\sqrt{\\frac{x_{ij}}{n}}",23.33844,12.16887,6.23128],
  ["\\sqrt{\\frac{1}{x_{ij}}}",23.33844,11.36394,7.03621],
  ["\\sqrt{\\frac{1+a_i^2}{n}}",30.76553,13.63306,4.76709],
  ["\\sqrt{\\frac{1}{1+a_i^2}}",30.76553,11.06703,7.33311],
  ["\\sqrt{\\frac{x_i^j}{n}}",20.6706,14.17422,4.22592],
  ["\\sqrt{\\frac{1}{x_i^j}}",20.6706,10.52586,7.87428],
  ["\\sqrt{\\frac{A_x^T}{n}}",23.94351,13.38414,5.016],
  ["\\sqrt{\\frac{1}{A_x^T}}",23.94351,11.31595,7.0842],
  ["\\sqrt{\\frac{x_i^2}{x_i^2}}",20.83757,12.35004,6.05011],
  ["\\sqrt{\\frac{x_i^2+y_i^2}{x_i^2+y_i^2}}",35.18607,12.35004,6.05011],
  ["\\sqrt{\\frac{x_1^2+x_2^2}{x_1^2+x_2^2}}",35.41405,12.35004,6.05011],
  ["\\sqrt{\\frac{x_i^2-y_j^2}{x_i^2-y_j^2}}",35.29716,15.35007,9.05014],
  ["\\sqrt{\\frac{x_i^j}{x_i^j}}",20.6706,15.35007,9.05014],
  ["\\sqrt{\\frac{x_i}{x_i}}",20.10258,11.18277,7.21738],
  ["\\sqrt{\\frac{x_i+y_j}{x_i+y_j}}",34.03294,11.8425,6.55765],
  ["\\sqrt{\\frac{x^{n+1}}{x^{n+1}}}",30.38054,12.76117,5.63898],
  ["\\sqrt{\\frac{x^n}{x^n}}",21.83873,12.17087,6.22928],
  ["\\sqrt{\\frac{x_j^j}{x_j^j}}",20.6706,15.35007,9.05014]
];
await test(async(p,k,f,q)=>{
  const errors=new Map();
  await mixedMath(p,q,rows,(a,b)=>{
    const line=(delta,h)=>Math.abs(delta-a.line-Math.max(0,h)*a.unit);
    if(Math.abs(a.width-b.width)>.1||
       process.env.RILLMARK_ENGINE!=='firefox'&&(Math.abs(a.above-b.above)>.03||Math.abs(a.below-b.below)>.03)||
       line(a.before,b.above-11.8)>=1||line(a.after,b.below-4.7)>=1)
      errors.set(b.tex,[a.size,a.width,a.above,a.below,a.before,a.after]);
  });
  assert.equal(await q('#paper .rm-ratio-root').count(),rows.length);
  const ink=await radicalInk(q,'root-ratios',392,168,102);
  assert.equal(ink.length,rows.length);
  for(const [i,paint] of ink.entries()){
    const [tex,,height,depth]=rows[i];
    const {top,bar,num,den,above,below,axis}=paint;
    if(Math.abs(above+.4-height)>.26||Math.abs(below-depth)>.2||
       Math.abs(axis-2.5)>.1||!(top[0]<top[1]&&bar[0]<bar[1]&&top[1]+1<num[0]&&
       num[0]<num[1]&&num[1]+1<bar[0]&&bar[1]+1<den[0]&&den[0]<den[1]))
      errors.set(tex,[errors.get(tex),paint]);
  }
  assert.equal(errors.size,0,JSON.stringify([...errors]));
  const pairs=rows.reduce((n,[tex])=>n+(tex.match(/_[a-z0-9]\^/g)?.length??0),0);
  await checkFractionPairs(q,pairs);
});
console.log('A root around a scripted fraction aligns both arguments, the fraction axis and the 12pt, 18pt or 24pt sign');
