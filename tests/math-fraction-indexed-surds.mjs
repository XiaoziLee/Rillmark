import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import {checkFractionPairs} from './helpers/fraction-pairs.mjs';
import {radicalInk} from './helpers/radical-ink.mjs';

// 10pt pdfTeX textstyle. Recheck with tests/bench/verify-fractions.py.
// Each index appears on both sides of the rule. The radical always
// forces cramped style, even when it is in the numerator.
const rows=[
  ["\\frac{\\sqrt{(x+y)_i^2}}{n}",35.86661,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{(x+y)_i^2}}",35.86661,8.44843,8.49994],
  ["\\frac{\\sqrt{[x-y]_j^2}}{n}",34.25548,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{[x-y]_j^2}}",34.25548,8.44843,8.49994],
  ["\\frac{\\sqrt{\\lVert u\\rVert_2^2}}{n}",27.5587,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{\\lVert u\\rVert_2^2}}",27.5587,8.44843,8.49994],
  ["\\frac{\\sqrt{x_i}}{n}",16.67204,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{x_i}}",16.67204,8.44843,5.55898],
  ["\\frac{\\sqrt{y_j}}{n}",16.76091,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{y_j}}",16.76091,8.44843,6.04509],
  ["\\frac{\\sqrt{x_1+x_2}}{n}",31.9835,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{x_1+x_2}}",31.9835,8.44843,5.43994],
  ["\\frac{\\sqrt{x_i+y_j}}{n}",32.36629,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{x_i+y_j}}",32.36629,8.44843,8.49994],
  ["\\frac{\\sqrt{x_{i+1}+x_i}}{n}",39.05534,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{x_{i+1}+x_i}}",39.05534,8.44843,5.43994],
  ["\\frac{\\sqrt{x_i^2}}{n}",19.17091,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{x_i^2}}",19.17091,8.44843,8.49994],
  ["\\frac{\\sqrt{x_i^2+y_i^2}}{n}",33.51941,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{x_i^2+y_i^2}}",33.51941,8.44843,8.49994],
  ["\\frac{\\sqrt{x_1^2+x_2^2}}{n}",33.74739,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{x_1^2+x_2^2}}",33.74739,8.44843,8.49994],
  ["\\frac{\\sqrt{x_i^2-y_j^2}}{n}",33.63051,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{x_i^2-y_j^2}}",33.63051,8.44843,8.49994],
  ["\\frac{\\sqrt{x^2+y_2^2}}{n}",33.51941,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{x^2+y_2^2}}",33.51941,8.44843,8.49994],
  ["\\frac{\\sqrt{x^n}}{n}",18.40819,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{x^n}}",18.40819,8.44843,5.43994],
  ["\\frac{\\sqrt{x^{12}}}{n}",20.80986,10.77087,3.44841],
  ["\\frac{1}{\\sqrt{x^{12}}}",20.80986,8.44843,5.43994],
  ["\\frac{\\sqrt{x^2+y^n}}{n}",34.52057,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{x^2+y^n}}",34.52057,8.44843,8.49994],
  ["\\frac{\\sqrt{x^{n+1}}}{n}",26.95,10.82645,3.44841],
  ["\\frac{1}{\\sqrt{x^{n+1}}}",26.95,8.44843,5.43994],
  ["\\frac{\\sqrt{f_i}}{n}",16.03667,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{f_i}}",16.03667,8.44843,5.43994],
  ["\\frac{\\sqrt{f_j^2}}{n}",19.32027,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{f_j^2}}",19.32027,8.44843,8.49994],
  ["\\frac{\\sqrt{x_{12}}}{n}",20.80986,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{x_{12}}}",20.80986,8.44843,5.55898],
  ["\\frac{\\sqrt{x_{ij}}}{n}",19.9079,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{x_{ij}}}",19.9079,8.44843,6.04509],
  ["\\frac{\\sqrt{1+a_i^2}}{n}",29.09888,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{1+a_i^2}}",29.09888,8.44843,8.49994],
  ["\\frac{\\sqrt{x_i^j}}{n}",19.00394,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{x_i^j}}",19.00394,8.44843,8.49994],
  ["\\frac{\\sqrt{x_1^2+y_2^2+z_3^2}}{n}",47.66884,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{x_1^2+y_2^2+z_3^2}}",47.66884,8.44843,8.49994],
  ["\\frac{\\sqrt{x_i^2+y_i^2}}{\\sqrt{x_1+x_2}}",33.51941,13.49994,5.43994],
  ["\\frac{1+\\sqrt{x^2+y^n}}{2a}",44.64561,13.49994,3.44841]
];
await test(async(p,k,f,q)=>{
  const errors=new Map();
  await mixedMath(p,q,rows,(a,b)=>{
    for(const key of ['width','above','below']){
      const extra=key!=='width'&&a[key]>b[key]&&process.env.RILLMARK_ENGINE==='firefox'?
        Math.max(0,1/a.unit-.4)/2:0;
      if(Math.abs(a[key]-b[key])>.04+extra)errors.set(b.tex,[key,a[key],b[key]]);
    }
  },':scope > mfrac');
  assert.equal(errors.size,0,JSON.stringify([...errors]));
  assert.equal(await q('#paper .rm-script-root').count(),rows.length+1);
  const ink=await radicalInk(q,'indexed-surds',390);
  assert.equal(ink.length,rows.length);
  for(const [i,data] of ink.entries()){
    const [tex]=rows[i],why=JSON.stringify({tex,data});
    const {top,low,bar,num,den,axis}=data;
    assert.ok(Math.abs(axis-2.5)<.1&&bar[0]<bar[1],why);
    assert.ok(num[0]<num[1]&&num[1]+1<bar[0]&&bar[1]+1<den[0]&&den[0]<den[1],why);
    if(!tex.startsWith('\\frac{1}'))assert.ok(top[0]!=null&&top[1]+1<num[0],why);
    if(tex.includes('}{\\sqrt'))assert.ok(low[0]>bar[1]+1&&low[1]+1<den[0],why);
  }
  const pairs=rows.reduce((count,[tex])=>count+(tex.match(/_[a-z0-9]\^/g)?.length??0),0);
  await checkFractionPairs(q,pairs);
});
console.log('Indexed fraction radicals fit the pdfTeX metrics and keep both scripts clear of the painted rules');
