import {fenceInk} from './helpers/fence-ink.mjs';
import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// TeX Live 2026, article 10pt, amsmath. Width, height and depth from
// \setbox0=\hbox{$\textstyle ...$}. The discretionary left/right
// delimiters choose the 12pt and 18pt drawings in cmex10.
const rows=[
  ["\\left(\\frac{1}{2}\\right)",15.55284,8.50005,3.50006],
  ["\\left[\\frac{1}{2}\\right]",14.7195,8.50005,3.50006],
  ["\\left\\{\\frac{1}{2}\\right\\}",18.05284,8.50005,3.50006],
  ["\\left\\langle\\frac{1}{2}\\right\\rangle",15.83058,8.50005,3.50006],
  ["\\left(\\frac{x}{y}\\right)",18.87918,11.50008,6.50009],
  ["\\left[\\frac{x}{y}\\right]",16.37918,11.50008,6.50009],
  ["\\left\\{\\frac{x}{y}\\right\\}",20.2681,11.50008,6.50009],
  ["\\left\\langle\\frac{x}{y}\\right\\rangle",19.15695,11.50008,6.50009],
  ["\\left(\\frac{a}{b}\\right)",15.90436,8.50005,3.50006],
  ["\\left[\\frac{a}{b}\\right]",15.07101,8.50005,3.50006],
  ["\\left\\{\\frac{a}{b}\\right\\}",18.40436,8.50005,3.50006],
  ["\\left\\langle\\frac{a}{b}\\right\\rangle",16.1821,8.50005,3.50006],
  ["\\left(\\frac{b}{a}\\right)",15.90436,8.79842,3.50006],
  ["\\left[\\frac{b}{a}\\right]",15.07101,8.79842,3.50006],
  ["\\left\\{\\frac{b}{a}\\right\\}",18.40436,8.79842,3.50006],
  ["\\left\\langle\\frac{b}{a}\\right\\rangle",16.1821,8.79842,3.50006],
  ["\\left(\\frac{x+1}{x-1}\\right)",29.11533,11.50008,6.50009],
  ["\\left[\\frac{x+1}{x-1}\\right]",26.61533,11.50008,6.50009],
  ["\\left\\{\\frac{x+1}{x-1}\\right\\}",30.50424,11.50008,6.50009],
  ["\\left\\langle\\frac{x+1}{x-1}\\right\\rangle",29.3931,11.50008,6.50009],
  ["\\left(\\frac{a+b}{c+d}\\right)",28.33768,11.50008,6.50009],
  ["\\left[\\frac{a+b}{c+d}\\right]",25.83768,11.50008,6.50009],
  ["\\left\\{\\frac{a+b}{c+d}\\right\\}",29.7266,11.50008,6.50009],
  ["\\left\\langle\\frac{a+b}{c+d}\\right\\rangle",28.61545,11.50008,6.50009],
  ["\\left(\\frac{a-b}{c}\\right)",25.67104,8.79842,3.50006],
  ["\\left[\\frac{a-b}{c}\\right]",24.83769,8.79842,3.50006],
  ["\\left\\{\\frac{a-b}{c}\\right\\}",28.17104,8.79842,3.50006],
  ["\\left\\langle\\frac{a-b}{c}\\right\\rangle",25.94878,8.79842,3.50006],
  ["\\left(\\frac{x}{1+x}\\right)",29.00423,11.50008,6.50009],
  ["\\left[\\frac{x}{1+x}\\right]",26.50423,11.50008,6.50009],
  ["\\left\\{\\frac{x}{1+x}\\right\\}",30.39314,11.50008,6.50009],
  ["\\left\\langle\\frac{x}{1+x}\\right\\rangle",29.282,11.50008,6.50009]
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
  const data=await fenceInk(q,'fences');
  assert.equal(data.length,rows.length);
  const offsets=[];
  for(const [i,v] of data.entries()){
    const [tex,width,,depth]=rows[i],why=JSON.stringify({tex,v});
    assert.equal(v.bars.length,2,why);
    const [left,right]=v.bars;
    assert.ok(Math.abs(left[0]-(width-right[1]))<.25,why);
    assert.ok(Math.abs(left[1]-(width-right[0]))<.25,why);
    assert.ok(v.top+1<v.rule[0]&&v.rule[0]<v.rule[1]&&v.rule[1]+1<v.bottom,why);
    assert.ok(Number.isFinite(v.top)&&Number.isFinite(v.bottom),why);
    // The 10pt cmex10 left/right big and Big outlines reach the TeX
    // box edges within .01pt. Confirm the visible sign, not its reserve.
    for(const [l,r,h,d] of v.bars){
      assert.ok(l>0&&r<width&&r-l>1.25,why);
      offsets.push(Math.abs(h-(depth+5)),Math.abs(d-depth));
      assert.ok(offsets.at(-2)<.2&&offsets.at(-1)<.2,why);
    }
  }
  // Rounding at text size must not promote a small parenthesis to a
  // taller optical variant. Check signed edges at 60px above, then
  // compare the full painted height at four real paragraph sizes.
  for(const size of [16,18,24,32]){
    const font=size*1.06;
    const marks=await fenceInk(q,'fences-'+size,font);
    assert.equal(marks.length,rows.length);
    for(const [i,v] of marks.entries()){
      const [tex,width,,depth]=rows[i],why=JSON.stringify({tex,font,v});
      assert.equal(v.bars.length,2,why);
      const [left,right]=v.bars;
      assert.ok(Math.abs(left[0]+right[1]-width)<.25,why);
      assert.ok(Math.abs(left[1]+right[0]-width)<.25,why);
      for(const [l,r,h,d] of v.bars){
        assert.ok(l>0&&r<width&&r-l>1.25,why);
        assert.ok(Math.abs(h+d-5-2*depth)<.2,why);
        assert.ok(Math.abs((h-d)/2-2.5)*font/10<1.25,why);
      }
    }
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log('Max width and fence-end errors (pt)',Math.max(...widths),Math.max(...offsets));
});
console.log('Optical parentheses, brackets, braces and angles surround inline fractions without changing the axis');
