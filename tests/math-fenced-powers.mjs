import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import {fenceInk} from './helpers/fence-ink.mjs';

// The same power in a numerator and denominator need not use the same
// lift. TeX Live 2026, article 10pt with amsmath, textstyle hbox dimensions.
const rows=[
  ["\\left(\\frac{x^2}{2}\\right)",22.78201,11.50008,6.50009],
  ["\\left(\\frac{x^2}{y^2}\\right)",22.78201,11.50008,6.50009],
  ["\\left[\\frac{1}{x^2}\\right]",19.17093,8.50005,3.50006],
  ["\\left[\\frac{x^2}{y}\\right]",20.28201,11.50008,6.50009],
  ["\\left(\\frac{1+x^2}{1-x^2}\\right)",33.01816,11.50008,6.50009],
  ["\\left(\\frac{x^2+y^2}{2}\\right)",37.13051,11.50008,6.50009],
  ["\\left(\\frac{a^2+b^2}{c^2+d^2}\\right)",36.14334,11.50008,6.50009],
  ["\\left[\\frac{x^2+y^2}{a^2+b^2}\\right]",34.63051,11.50008,6.50009],
  ["\\left\\{\\frac{1+x^2}{2}\\right\\}",34.29597,11.50008,6.50009],
  ["\\left\\langle\\frac{x^2}{2}\\right\\rangle",23.05978,11.50008,6.50009],
  ["\\left\\lvert\\frac{1}{x^2}\\right\\rvert",17.50421,8.50006,3.50006],
  ["\\left\\lVert\\frac{a^2}{b^2}\\right\\rVert",21.75162,11.50009,6.50009],
  ["\\left(\\frac{x^n}{y^n}\\right)",23.78317,11.50008,6.50009],
  ["\\left(\\frac{a^n}{n}\\right)",20.80835,9.10788,3.50006],
  ["\\left(\\frac{x}{x^n+1}\\right)",33.90822,11.50008,6.50009]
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
    assert.ok(Math.abs(actual.before-actual.line)<1,why);
    assert.ok(Math.abs(actual.after-actual.line-after)<1,why);
  });
  const ink=await fenceInk(q,'fenced-powers',60,320);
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
  const lifts=await q('#paper .rm-frac-power > msup').evaluateAll(async terms=>{
    const rect=n=>n.getBoundingClientRect();
    const mark=n=>n.appendChild(document.createElementNS(n.namespaceURI,'mspace'));
    const result=[];
    for(const size of [16,24,32,48]){
      for(const term of terms)term.closest('math').style.fontSize=size+'px';
      rect(terms[0]);await document.fonts.ready;
      for(const term of terms){
        const [base,exp]=term.children;
        const a=mark(base),b=mark(exp);
        const dy=(rect(a).top-rect(b).top)*10/size;
        const lower=term.closest('mfrac').lastElementChild.contains(term);
        a.remove();b.remove();
        result.push(Math.abs(dy-(lower?1.99998:3.01779)));
      }
    }
    return result;
  });
  assert.equal(lifts.length,4*rows.reduce((n,[tex])=>n+tex.split('^').length-1,0));
  assert.ok(Math.max(...lifts)<.025,JSON.stringify(lifts));
  if(process.env.RILLMARK_MATH_METRICS)console.log('Fenced power width, tip and lift errors (pt)',
    Math.max(...widths),Math.max(...tips),Math.max(...lifts));
});
console.log('Powers inside delimited fractions keep the two TeX lifts and the required sign size');
