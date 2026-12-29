import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// TeX Live 2026, article 10pt + amsmath. Each reference is the width,
// height and depth of \setbox0=\hbox{$\textstyle ...$}, in pt.
const rows=[
  ["\\frac{1}{2}",6.38612,8.44843,3.44841],
  ["\\frac{x}{2}",6.93472,6.9512,3.44841],
  ["\\frac{1}{x}",6.93472,8.44843,3.44841],
  ["\\frac{y}{1}",6.70674,7.47496,3.44841],
  ["\\frac{1}{y}",6.70674,8.44843,4.80951],
  ["\\frac{a}{2}",6.73764,6.9512,3.44841],
  ["\\frac{1}{a}",6.73764,8.44843,3.44841],
  ["\\frac{b}{1}",6.38612,8.79842,3.44841],
  ["\\frac{1}{b}",6.38612,8.44843,3.44841],
  ["\\frac{k}{2}",6.82016,8.79842,3.44841],
  ["\\frac{1}{k}",6.82016,8.44843,3.44841],
  ["\\frac{n}{1}",7.34332,6.9512,3.44841],
  ["\\frac{1}{n}",7.34332,8.44843,3.44841],
  ["\\frac{a+b}{2}",16.39322,8.79842,3.44841],
  ["\\frac{1}{a+b}",16.39322,8.44843,4.28175],
  ["\\frac{1+x}{1}",17.05977,8.44843,3.44841],
  ["\\frac{1}{1+x}",17.05977,8.44843,4.28175],
  ["\\frac{2x}{2}",10.92085,8.44843,3.44841],
  ["\\frac{1}{2x}",10.92085,8.44843,3.44841],
  ["\\frac{12}{1}",10.37225,8.44843,3.44841],
  ["\\frac{1}{12}",10.37225,8.44843,3.44841],
  ["\\frac{x}{y}",6.93472,6.9512,4.80951],
  ["\\frac{a}{b}",6.73764,6.9512,3.44841],
  ["\\dfrac{1}{2}",7.40001,13.20952,6.85951],
  ["\\tfrac{1}{2}",6.38612,8.44843,3.44841],
  ["\\frac{\\alpha}{\\beta}",7.59875,6.9512,4.80951],
  ["f(\\frac{1}{2})",20.13618,8.44843,3.44841],
  ["\\frac{1}{2}+\\frac{1}{2}",24.99438,8.44843,3.44841]
];
await test(async(p,k,f,q)=>{
  await mixedMath(p,q,rows,(actual,ref,message)=>{
    assert.ok(Math.abs(actual.width-ref.width)<.28,message);
    if(process.env.RILLMARK_ENGINE!=='firefox'){
      assert.ok(Math.abs(actual.above-ref.above)<.23,message);
      assert.ok(Math.abs(actual.below-ref.below)<.16,message);
    }
    if(ref.tex.startsWith('\\dfrac')){
      // An explicit display fraction must make room in this paragraph.
      assert.ok(actual.before>actual.line&&actual.after>actual.line,message);
    }else{
      assert.ok(Math.abs(actual.before-actual.line)<1&&Math.abs(actual.after-actual.line)<1,message);
    }
  });
});
console.log('Inline Latin, Greek and numeric fractions keep TeX side bearings, script widths and prose leading');
