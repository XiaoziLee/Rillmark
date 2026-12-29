import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// TeX Live 2026, amsmath 10pt article. Width, height and depth from
// \setbox0=\hbox{$\textstyle ...$} and \the\wd0,\the\ht0,\the\dp0.
const rows=[
  ["\\sqrt{x}",14.04863,8.00272,2.39725],
  ["\\sqrt{y}",13.59496,7.0305,3.36946],
  ["\\sqrt{a}",13.61925,8.00272,2.39725],
  ["\\sqrt{b}",12.62502,9.32217,1.07779],
  ["\\sqrt{p}",13.36461,7.0305,3.36946],
  ["\\sqrt{1}",13.33337,9.07217,1.32779],
  ["\\sqrt{k}",13.8542,9.32217,1.07779],
  ["\\sqrt{\\theta}",13.30559,9.32217,1.07779],
  ["\\sqrt{\\pi}",14.39241,8.00272,2.39725],
  ["\\sqrt{i}",11.77849,9.14757,1.2524],
  ["\\sqrt{t}",11.94447,8.92534,1.47462],
  ["\\sqrt{\\alpha}",14.7674,8.00272,2.39725],
  ["\\sqrt{\\sigma}",14.40627,8.00272,2.39725],
  ["\\sqrt{u}",14.05794,8.00272,2.39725],
  ["\\sqrt{e}",12.98962,8.00272,2.39725],
  ["\\sqrt{z}",13.42366,8.00272,2.39725],
  ["\\sqrt[3]{x}",14.67375,8.00272,2.39725],
  ["\\sqrt[n]{x}",15.67491,8.00272,2.39725],
  ["\\sqrt[3]{y}",14.22008,7.0305,3.36946]
];

await test(async(p,k,f,q)=>{
  await mixedMath(p,q,rows,(actual,ref,message)=>{
    assert.ok(Math.abs(actual.width-ref.width)<.25,message);
    if(process.env.RILLMARK_ENGINE!=='firefox'){
      assert.ok(Math.abs(actual.above-ref.above)<.2,message);
      assert.ok(Math.abs(actual.below-ref.below)<.2,message);
    }
    assert.ok(Math.abs(actual.before-actual.line)<1&&Math.abs(actual.after-actual.line)<1,message);
  });
});
console.log('Inline TeX radicals preserve mixed Chinese and Latin baselines and paragraph leading');
