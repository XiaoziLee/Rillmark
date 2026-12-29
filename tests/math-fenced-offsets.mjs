import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import {fenceInk} from './helpers/fence-ink.mjs';

// TeX Live 2026, article 10pt with amsmath. Textstyle hbox dimensions.
// Unlike signs in the 7pt fraction, each 10pt +/- gets 4mu on each side.
const rows=[
  ["\\left(1+\\frac{1}{n}\\right)",33.7322,8.50005,3.50006],
  ["\\left(1-\\frac{1}{n}\\right)",33.7322,8.50005,3.50006],
  ["\\left(1+\\frac{x}{y}\\right)",36.10133,11.50008,6.50009],
  ["\\left(\\frac{a}{b}+1\\right)",33.12651,8.50005,3.50006],
  ["\\left(1-\\frac{x^2}{2}\\right)",40.00417,11.50008,6.50009],
  ["\\left[1+\\frac{x+1}{x-1}\\right]",43.83748,11.50008,6.50009],
  ["\\left(\\frac12-\\frac13\\right)",34.1611,8.50005,3.50006],
  ["\\left(\\frac ab+\\frac ba\\right)",34.86414,8.79842,3.50006],
  ["\\left(\\frac1x-\\frac1y\\right)",37.80806,11.50008,6.50009],
  ["\\left|\\frac12+x\\right|",30.99019,8.50006,3.50006],
  ["\\left|1-\\frac xy\\right|",30.82353,11.50009,6.50009],
  ["\\left\\lVert x-\\frac{a}{b}\\right\\rVert",35.7862,8.50006,3.50006],
  ["\\left\\{x-\\frac{1}{n}\\right\\}",36.94745,8.50005,3.50006],
  ["\\left(\\frac12+x\\right)",33.49025,8.50005,3.50006],
  ["\\left(x+\\frac{y}{z}\\right)",33.81087,8.50005,3.50006]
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
  const ink=await fenceInk(q,'fenced-offsets',60,320);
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
  const spacing=await q('#paper :is(.rm-text-pair,.rm-text-bars)').evaluateAll(async terms=>{
    const result=[],rect=n=>n.getBoundingClientRect();
    for(const size of [16,24,32,48]){
      for(const term of terms)term.closest('math').style.fontSize=size+'px';
      rect(terms[0]);await document.fonts.ready;
      for(const term of terms){
        const [l,a,sign,b,r]=[...term.children];
        result.push([sign.textContent,
          (rect(b).left-rect(a).right)*10/size,
          (rect(r).left-rect(l).right)*10/size]);
      }
    }
    return result;
  });
  assert.equal(spacing.length,4*rows.length);
  const gaps=[];
  for(const [i,[sign,gap,span]] of spacing.entries()){
    const [expr]=rows[i%rows.length];
    assert.equal(sign,expr.replace(/\\frac\{[^}]+\}\{[^}]+\}/g,'').includes('+')?'+':'−',expr);
    gaps.push(Math.abs(gap-12.22222));
    assert.ok(gaps.at(-1)<.04,JSON.stringify({expr,sign,gap,span}));
    assert.ok(span>gap+10,expr);
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log('Binary width, tip and sign advance errors (pt)',
    Math.max(...widths),Math.max(...tips),Math.max(...gaps));
});
console.log('Sums and differences of fractions retain their binary spacing inside delimiters');
