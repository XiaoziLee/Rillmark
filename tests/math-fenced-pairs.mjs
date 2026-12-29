import {checkFractionPairs} from './helpers/fraction-pairs.mjs';
import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import {fenceInk} from './helpers/fence-ink.mjs';

// TeX Live 2026, article 10pt, amsmath. Textstyle hbox dimensions.
// The visible 18pt sign can be shorter than a subscript pair; the
// complete formula must retain its own descent even in this case.
const rows=[
  ["\\left(\\frac{x_i^2}{y_j^2}\\right)",22.78201,11.50008,6.98666],
  ["\\left(\\frac{x_i^2}{x_i^2}\\right)",22.78201,11.50008,6.50009],
  ["\\left(\\frac{x_i^2}{1}\\right)",22.78201,11.50008,6.50009],
  ["\\left(\\frac{1}{x_i^2}\\right)",22.78201,11.50008,6.50009],
  ["\\left(\\frac{x_n^2}{x_n^2}\\right)",23.78317,11.50008,6.50009],
  ["\\left[\\frac{x_i^n}{y_j^m}\\right]",22.79134,11.50008,6.70178],
  ["\\left[\\frac{1}{x_i^n}\\right]",21.28317,11.50008,6.50009],
  ["\\left[\\frac{x_i^2}{x_i}\\right]",20.28201,11.50008,6.50009],
  ["\\left[\\frac{x_i}{x_i^2}\\right]",20.28201,11.50008,6.50009],
  ["\\left(\\frac{a_1^2+b_1^2}{2}\\right)",36.14334,11.50008,6.50009],
  ["\\left(\\frac{x_i^2-y_i^2}{x_j^2+y_j^2}\\right)",37.24161,11.50008,6.98666],
  ["\\left(\\frac{f_i^2}{g_i^2}\\right)",22.93137,11.50008,6.50009],
  ["\\left|\\frac{x_i^2}{x_j^2}\\right|",17.50421,11.50009,6.98666],
  ["\\left\\lVert\\frac{x_i^2}{y_j^2}\\right\\rVert",21.9487,11.50009,6.98666],
  ["\\left\\{\\frac{x_i^2}{y_j^2}\\right\\}",24.17093,11.50008,6.98666],
  ["\\left\\langle\\frac{x_i^2}{y_j^2}\\right\\rangle",23.05978,11.50008,6.98666],
  ["\\left(\\frac{x_i^j}{x_i^j}\\right)",22.61504,12.09679,7.09679],
  ["\\left(\\frac{x_j^j}{x_j^j}\\right)",25.39287,14.5001,9.50012],
  ["\\left(\\frac{A_x^T}{B_y^T}\\right)",26.25703,11.53442,6.50009],
  ["\\left(\\frac{T_i^2}{A_j^n}\\right)",25.26236,11.50008,6.70178],
  ["\\left|\\frac{x_j^j}{x_j^j}\\right|",17.33723,14.50012,9.50012],
  ["\\left(1+\\frac{x_i^2}{y_j^2}\\right)",40.00417,11.50008,6.98666],
  ["\\left(\\frac{x_i^2}{y_j^2}\\right)^2",27.26814,13.53899,6.98666],
  ["\\left[\\frac{x_j^j}{x_j^j}\\right]",21.22618,14.5001,9.50012],
  ["\\left\\{\\frac{x_j^j}{x_j^j}\\right\\}",25.67061,14.5001,9.50012],
  ["\\left\\langle\\frac{x_j^j}{x_j^j}\\right\\rangle",25.67061,14.5001,9.50012],
  ["\\left\\lVert\\frac{x_j^j}{x_j^j}\\right\\rVert",21.78172,14.50012,9.50012]
];

await test(async(p,k,f,q)=>{
  const widths=[];
  await mixedMath(p,q,rows,(actual,ref,why)=>{
    widths.push(Math.abs(actual.width-ref.width));
    assert.ok(widths.at(-1)<.075,why);
    if(process.env.RILLMARK_ENGINE!=='firefox'){
      assert.ok(Math.abs(actual.above-ref.above)<.05,why);
      assert.ok(Math.abs(actual.below-ref.below)<.05,why);
    }
    const after=Math.max(0,ref.below-4.7)*actual.unit;
    const before=Math.max(0,ref.above-11.8)*actual.unit;
    assert.ok(Math.abs(actual.before-actual.line-before)<1,why);
    assert.ok(Math.abs(actual.after-actual.line-after)<1,why);
  });
  const ink=await fenceInk(q,'fenced-pairs',60,320,96,66);
  assert.equal(ink.length,rows.length);
  const tips=[];
  for(const [i,v] of ink.entries()){
    const [tex,width,,depth]=rows[i],why=JSON.stringify({tex,v});
    assert.equal(v.bars.length,tex.includes('\\lVert')?4:2,why);
    assert.ok(v.top+1<v.rule[0]&&v.rule[0]<v.rule[1]&&v.rule[1]+1<v.bottom,why);
    assert.ok(Number.isFinite(v.top)&&Number.isFinite(v.bottom),why);
    const sign=depth>9 ? 9.50012 : 6.50009;
    for(const [left,right,h,d] of v.bars){
      tips.push(Math.abs(h-5-sign),Math.abs(d-sign));
      assert.ok(tips.at(-2)<.2&&tips.at(-1)<.2,why);
      assert.ok(left>0&&right<width,why);
    }
  }
  const expected=rows.reduce((n,[expr])=>n+expr.split('\\right')[0].split('^').length-1,0);
  const peak=await checkFractionPairs(q,expected);
  if(process.env.RILLMARK_MATH_METRICS)console.log('Fenced paired width, sign tip, drop and rise errors (pt)',
    Math.max(...widths),Math.max(...tips),...peak);
});
console.log('Paired scripts preserve descender clearance and choose the 18pt or 24pt signs');
