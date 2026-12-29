import {fenceInk} from './helpers/fence-ink.mjs';
import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// TeX Live 2026, article 10pt, amsmath. Width, height and depth from
// \setbox0=\hbox{$\textstyle ...$}. The discretionary left/right
// delimiters use two or three 6pt sections on each side.
const rows=[
  ["\\left|\\frac{1}{2}\\right|",13.05278,8.50006,3.50006],
  ["\\left\\lVert\\frac{1}{2}\\right\\rVert",17.49727,8.50006,3.50006],
  ["\\left|\\frac{x}{y}\\right|",13.60138,11.50009,6.50009],
  ["\\left\\lVert\\frac{x}{y}\\right\\rVert",18.04587,11.50009,6.50009],
  ["\\left|\\frac{a}{b}\\right|",13.4043,8.50006,3.50006],
  ["\\left\\lVert\\frac{a}{b}\\right\\rVert",17.84879,8.50006,3.50006],
  ["\\left|\\frac{b}{a}\\right|",13.4043,8.79842,3.50006],
  ["\\left\\lVert\\frac{b}{a}\\right\\rVert",17.84879,8.79842,3.50006],
  ["\\left|\\frac{x}{2}\\right|",13.60138,8.50006,3.50006],
  ["\\left\\lVert\\frac{x}{2}\\right\\rVert",18.04587,8.50006,3.50006],
  ["\\left|\\frac{1}{n}\\right|",14.00998,8.50006,3.50006],
  ["\\left\\lVert\\frac{1}{n}\\right\\rVert",18.45447,8.50006,3.50006],
  ["\\left|\\frac{b}{y}\\right|",13.3734,11.50009,6.50009],
  ["\\left\\lVert\\frac{b}{y}\\right\\rVert",17.81789,11.50009,6.50009],
  ["\\left|\\frac{y}{x}\\right|",13.60138,8.50006,3.50006],
  ["\\left\\lVert\\frac{y}{x}\\right\\rVert",18.04587,8.50006,3.50006],
  ["\\left|\\frac{g}{f}\\right|",13.75073,11.50009,6.50009],
  ["\\left\\lVert\\frac{g}{f}\\right\\rVert",18.19522,11.50009,6.50009],
  ["\\left|\\frac{x+1}{x-1}\\right|",23.83752,11.50009,6.50009],
  ["\\left\\lVert\\frac{x+1}{x-1}\\right\\rVert",28.28201,11.50009,6.50009],
  ["\\left|\\frac{a+b}{c+d}\\right|",23.05988,11.50009,6.50009],
  ["\\left\\lVert\\frac{a+b}{c+d}\\right\\rVert",27.50436,11.50009,6.50009],
  ["\\left|\\frac{a-b}{c}\\right|",23.17097,8.79842,3.50006],
  ["\\left\\lVert\\frac{a-b}{c}\\right\\rVert",27.61546,8.79842,3.50006],
  ["\\left|\\frac{x}{1+x}\\right|",23.72643,11.50009,6.50009],
  ["\\left\\lVert\\frac{x}{1+x}\\right\\rVert",28.17091,11.50009,6.50009],
  ["\\left|\\frac{A}{B}\\right|",15.44965,8.72066,3.50006],
  ["\\left\\lVert\\frac{A}{B}\\right\\rVert",19.89413,8.72066,3.50006],
  ["\\left|\\frac{2}{x}\\right|",13.60138,8.50006,3.50006],
  ["\\left\\lVert\\frac{2}{x}\\right\\rVert",18.04587,8.50006,3.50006],
  ["\\left|\\frac{f}{g}\\right|",13.75073,11.50009,6.50009],
  ["\\left\\lVert\\frac{f}{g}\\right\\rVert",18.19522,11.50009,6.50009],
  ["\\left|\\frac{f}{x}\\right|",13.75073,11.50009,6.50009],
  ["\\left\\lVert\\frac{f}{x}\\right\\rVert",18.19522,11.50009,6.50009],
  ["\\left|\\frac{j}{x}\\right|",13.60138,9.093,3.50006],
  ["\\left\\lVert\\frac{j}{x}\\right\\rVert",18.04587,9.093,3.50006],
  ["\\left|\\frac{Q}{x}\\right|",15.36443,11.50009,6.50009],
  ["\\left\\lVert\\frac{Q}{x}\\right\\rVert",19.80891,11.50009,6.50009],
  ["\\left|\\frac{2+y}{2}\\right|",23.49844,8.97218,3.50006],
  ["\\left\\lVert\\frac{2+y}{2}\\right\\rVert",27.94293,8.97218,3.50006],
  ["\\left|\\frac{a-y}{x}\\right|",23.96106,8.79442,3.50006],
  ["\\left\\lVert\\frac{a-y}{x}\\right\\rVert",28.40555,8.79442,3.50006]
];

await test(async(p,k,f,q)=>{
  const widths=[];
  await mixedMath(p,q,rows,(actual,ref,why)=>{
    widths.push(Math.abs(actual.width-ref.width));
    assert.ok(widths.at(-1)<.05,why);
    if(process.env.RILLMARK_ENGINE!=='firefox'){
      assert.ok(Math.abs(actual.above-ref.above)<.05,why);
      assert.ok(Math.abs(actual.below-ref.below)<.05,why);
    }
    const after=Math.max(0,ref.below-4.7)*actual.unit;
    assert.ok(Math.abs(actual.before-actual.line)<1,why);
    assert.ok(Math.abs(actual.after-actual.line-after)<1,why);
  });
  const data=await fenceInk(q,'bars');
  assert.equal(data.length,rows.length);
  const offsets=[];
  for(const [i,v] of data.entries()){
    const [tex,width,,depth]=rows[i],why=JSON.stringify({tex,v});
    const pair=tex.includes('\\lVert'),advance=pair?5.55556:3.33333;
    const n=pair?2:1;
    assert.equal(v.bars.length,2*n,why);
    const center=bars=>bars.reduce((x,bar)=>x+bar[0]+bar[1],0)/(n*2);
    assert.ok(Math.abs(center(v.bars.slice(0,n))-advance/2)<.2,why);
    assert.ok(Math.abs(center(v.bars.slice(n))-(width-advance/2))<.2,why);
    assert.ok(v.top+1<v.rule[0]&&v.rule[0]<v.rule[1]&&v.rule[1]+1<v.bottom,why);
    assert.ok(Number.isFinite(v.top)&&Number.isFinite(v.bottom),why);
    // Some capital letters exceed the short sign's top. The vertical
    // stroke itself is always symmetric about the 2.5pt fraction axis.
    for(const [,,h,d] of v.bars){
      offsets.push(Math.abs(h-(depth+5)),Math.abs(d-depth));
      assert.ok(offsets.at(-2)<.2&&offsets.at(-1)<.2,why);
    }
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log('Max width and bar-end errors (pt)',Math.max(...widths),Math.max(...offsets));
});
console.log('Absolute values and norms over inline fractions keep centred, visible single and double bars');
