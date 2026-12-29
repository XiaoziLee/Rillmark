import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import {fenceInk} from './helpers/fence-ink.mjs';

// TeX Live 2026, article 10pt with amsmath, textstyle hbox dimensions.
// 5pt subscripts drop at least 1pt below the 7pt numerator or denominator.
const rows=[
  ["\\left(\\frac{a_1}{b_1}\\right)",22.58493,11.50008,6.50009],
  ["\\left(\\frac{a_i}{b_j}\\right)",21.84995,11.50008,6.50009],
  ["\\left(\\frac{1}{x_i}\\right)",22.04703,11.50008,6.50009],
  ["\\left[\\frac{x_i}{1}\\right]",18.43594,8.50005,3.50006],
  ["\\left[\\frac{x_i}{y_j}\\right]",19.6359,11.50008,6.50009],
  ["\\left(\\frac{x_1+x_2}{2}\\right)",34.58075,8.50005,3.50006],
  ["\\left(\\frac{f_i}{g_j}\\right)",21.9816,11.50008,6.50009],
  ["\\left(\\frac{T_2}{Q_1}\\right)",24.54506,11.50008,6.50009],
  ["\\left(\\frac{x_i+x_j}{x_i-x_j}\\right)",36.56763,11.50008,6.50009],
  ["\\left\\{\\frac{n_i}{n_j}\\right\\}",24.41255,11.50008,6.50009],
  ["\\left|\\frac{x_i}{x_j}\\right|",17.33723,11.50009,6.50009],
  ["\\left\\lVert\\frac{x_i}{x_j}\\right\\rVert",21.78172,11.50009,6.50009],
  ["\\left\\langle\\frac{x_i}{x_j}\\right\\rangle",22.8928,11.50008,6.50009],
  ["\\left(\\frac{1+x_j}{1-x_j}\\right)",32.85118,11.50008,6.50009],
  ["\\left(\\frac{x^2}{x_i}\\right)",22.78201,11.50008,6.50009],
  ["\\left(\\frac{x_i}{x^2}\\right)",20.00427,8.50005,3.50006],
  ["\\left[0,\\frac{1}{x_i}\\right)",30.24146,11.50008,6.50009],
  ["\\left(1+\\frac{1}{x_i}\\right)",39.26918,11.50008,6.50009],
  ["\\left(\\frac{x_i}{y_j}\\right)^2",26.62202,13.53899,6.50009],
  ["\\left[\\frac{x_{ij}}{y_j}\\right]^2",27.26901,13.53899,6.50009],
  ["\\left(\\frac{a_{ij}}{b_{ij}}\\right)",25.0858,11.50008,6.50009],
  ["\\left(\\frac{x_{i+1}}{x_i}\\right)",30.58884,11.50008,6.50009],
  ["\\left[\\frac{x_i}{x_{i+1}}\\right]",28.08884,11.50008,6.50009],
  ["\\left(\\frac{x_{i-1}}{x_j}\\right)^2",35.35272,13.53899,6.50009],
  ["\\left(\\frac{x_j}{x_{j-1}}\\right)",31.4346,11.50008,6.50009],
  ["\\left[\\frac{a_{12}}{b_{21}}\\right]",23.48776,11.50008,6.50009],
  ["\\left(\\frac{a_{11}-a_{12}}{a_{21}}\\right)",43.88109,11.50008,6.50009],
  ["\\left(\\frac{1}{x_{n+1}}\\right)^2",36.81111,13.53899,6.50009],
  ["\\left[\\frac{x_{n+1}}{1}\\right]",28.7139,8.50005,3.50006],
  ["\\left(\\frac{x_{i-1}+x_{i+1}}{2}\\right)",53.2499,11.50008,6.50009],
  ["\\left(\\frac{y_{i+1}-y_i}{x_{i+1}-x_i}\\right)",44.54143,11.50008,6.50009],
  ["\\left[\\frac{f_{ij}}{g_{ij}}\\right]^2",26.63557,13.53899,6.50009],
  ["\\left(\\frac{x_{i+k}}{x_{i-k}}\\right)",31.33533,11.50008,6.50009],
  ["\\left(\\frac{x_{i+j}}{x_{ij}}\\right)",30.42186,11.50008,6.50009],
  ["\\left[\\frac{x_{ij}}{x_{i+j}}\\right]",27.92186,11.50008,6.50009],
  ["\\left(\\frac{a_{ij}}{b_{jk}}\\right)^2",29.95467,13.53899,6.50009],
  ["\\left(\\frac{a_{k-1}}{a_{k+1}}\\right)",31.87323,11.50008,6.50009],
  ["\\left(\\frac{x_{ij}}{1}\\right)",22.50514,8.50005,3.50006],
  ["\\left(\\frac{1}{x_{i+1}}\\right)",30.58884,11.50008,6.50009]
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
  const ink=await fenceInk(q,'fenced-indices',60,360,96);
  assert.equal(ink.length,rows.length);
  const tips=[];
  for(const [i,v] of ink.entries()){
    const [tex,width,,depth]=rows[i],why=JSON.stringify({tex,v});
    assert.equal(v.bars.length,tex.includes('\\lVert')?4:2,why);
    assert.ok(v.top+1<v.rule[0]&&v.rule[0]<v.rule[1]&&v.rule[1]+1<v.bottom,why);
    assert.ok(Number.isFinite(v.top)&&Number.isFinite(v.bottom),why);
    for(const [left,right,h,d] of v.bars){
      tips.push(Math.abs(h-5-depth),Math.abs(d-depth));
      assert.ok(tips.at(-2)<.2&&tips.at(-1)<.2,why);
      assert.ok(left>0&&right<width,why);
    }
  }
  const subs=await q('#paper .rm-frac-index > msub').evaluateAll(async terms=>{
    const rect=n=>n.getBoundingClientRect();
    const mark=n=>n.appendChild(document.createElementNS(n.namespaceURI,'mspace'));
    const result=[];
    for(const px of [16,24,32,48]){
      for(const term of terms)term.closest('math').style.fontSize=px+'px';
      rect(terms[0]);await document.fonts.ready;
      for(const term of terms){
        const [base,lower]=term.children,a=mark(base),b=mark(lower);
        const x=(rect(lower).left-rect(base).left)*10/px;
        const y=(rect(b).top-rect(a).top)*10/px;
        a.remove();b.remove();
        result.push([term.textContent,x,y]);
      }
    }
    return result;
  });
  assert.equal(subs.length,4*rows.reduce((n,[tex])=>n+tex.split('_').length-1,0));
  const shifts=[];
  for(const [term,x,y] of subs){
    const expected={a:4.33765,f:3.89937,T:4.72327,x:4.53473}[term[0]];
    const why=JSON.stringify({term,x,y,expected});
    const label=term.slice(1);
    const drop=/[bdfhkl]/.test(label)?1.06111:/[A-Z]/.test(label)?1.00557:1;
    shifts.push(Math.abs(y-drop));
    assert.ok(shifts.at(-1)<.025,why);
    if(expected)assert.ok(Math.abs(x-expected)<.025,why);
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log('Fenced subscript width, sign and drop errors (pt)',
    Math.max(...widths),Math.max(...tips),Math.max(...shifts));
});
console.log('Fenced indices retain the TeX subscript drop, advance and descender clearance');
