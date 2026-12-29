import {checkFractionPairs} from './helpers/fraction-pairs.mjs';
import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import {fractionInk} from './helpers/fraction-ink.mjs';
import assert from 'node:assert/strict';

// TeX Live 2026, article 10pt with amsmath. Read \the\wd0, \the\ht0,
// \the\dp0 after \setbox0=\hbox{$\textstyle\frac{x_i^2}{y_j^2}$}.
// \tracingoutput=1 records a separate vbox for both scripts. Script
// baselines and italic correction can be read from the shifted hboxes.
const rows=[
  ["\\frac{x_i^2}{y_j^2}",10.83755,11.33997,6.98666],
  ["\\frac{1}{x_i^2}",10.83755,8.44843,6.01445],
  ["\\frac{x_i^2}{1}",10.83755,11.33997,3.44841],
  ["\\frac{x_i^n}{y_j^m}",13.34688,10.27052,6.70178],
  ["\\frac{1}{x_i^n}",11.83871,8.44843,5.72957],
  ["\\frac{a_1^2+b_1^2}{2}",24.19888,11.33997,3.44841],
  ["\\frac{x_n^2}{x_n^2}",11.83871,11.33997,5.4484],
  ["\\frac{x_n^j}{x_n^j}",11.83871,11.45009,5.91722],
  ["\\frac{x_i^j}{x_i^j}",10.67058,12.09679,7.09679],
  ["\\frac{x_j^j}{x_j^j}",10.67058,13.069,8.069],
  ["\\frac{x_k^2}{x_k^2}",11.30629,11.33997,6.15433],
  ["\\frac{f_i^2}{g_i^2}",10.98691,11.33997,6.01445],
  ["\\frac{y^2_i}{y^2_i}",10.60957,11.33997,6.01445],
  ["\\frac{T_i^2}{A_j^n}",13.3179,11.33997,6.70178],
  ["\\frac{x_i^n}{1+x_i^n}",21.96376,10.27052,5.72957],
  ["\\frac{x_i^2-y_i^2}{x_j^2+y_j^2}",25.29715,11.33997,6.98666],
  ["\\frac{1}{a_1^2+b_1^2}",24.19888,8.44843,5.90433],
  ["\\frac{p_k^2}{P_k^2}",12.47054,11.33997,6.15433],
  ["\\frac{x_i^2}{x_i^2}",10.83755,11.33997,6.01445],
  ["\\frac{a_1^n}{a_2^n}",11.64163,10.27052,5.61945],
  ["\\frac{x_i^2}{x_i}",10.83755,11.33997,4.44841],
  ["\\frac{n_0^2}{n_1^2}",11.24615,11.33997,5.90433],
  ["\\frac{A_x^T}{B_y^T}",14.31258,11.53442,6.48883],
  ["\\tfrac{x_i^2}{y_j^2}",10.83755,11.33997,6.98666]
];

await test(async(p,k,f,q)=>{
  const widths=[];
  await mixedMath(p,q,rows,(actual,ref,message)=>{
    widths.push(Math.abs(actual.width-ref.width));
    assert.ok(widths.at(-1)<.04,message);
    if(process.env.RILLMARK_ENGINE!=='firefox'){
      assert.ok(Math.abs(actual.above-ref.above)<.045,message);
      assert.ok(Math.abs(actual.below-ref.below)<.045,message);
    }
    // The prose line has about 1.18em above its baseline and .47em
    // below. Tall pairs must add the missing clearance on each side.
    const before=Math.max(0,ref.above-11.8)*actual.unit;
    const after=Math.max(0,ref.below-4.7)*actual.unit;
    assert.ok(Math.abs(actual.before-actual.line-before)<1,message);
    assert.ok(Math.abs(actual.after-actual.line-after)<1,message);
  });
  const expected=rows.reduce((n,[expr])=>n+expr.split('^').length-1,0);
  const peak=await checkFractionPairs(q,expected);
  if(process.env.RILLMARK_MATH_METRICS)console.log('Paired width and script errors',Math.max(...widths),peak);
  const ink=await fractionInk(p,'msubsup');
  for(const i of [0,1]){
    // The 5pt i and j have identical ascenders. The smaller denominator
    // lift makes its clear space between the two scripts smaller too.
    const gap=ink.indices[i][0]-ink.labels[i][1]-1;
    assert.ok(gap>=5,JSON.stringify(ink));
  }
});console.log('Upper and lower scripts in fractions keep the TeX script gap, italic correction and line clearance through standalone HTML');
