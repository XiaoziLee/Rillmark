import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// TeX Live 2026, amsmath in a 10pt article. Reference hbox dimensions
// in points for each textstyle expression, including its script space.
const rows=[
  ["\\sin^\\alpha",17.97656,7.22028,0],
  ["\\log_\\beta",18.31082,6.94444,3.80553],
  ["\\log_2^3",17.40282,8.98335,2.47217],
  ["\\cos^2",17.87503,8.14003,0],
  ["\\tan^{-1}",25.18063,8.1897,0],
  ["\\sin^{n+1}",27.84618,8.7175,0],
  ["\\log_{\\Omega}^\\beta",19.12505,9.66663,2.93883],
  ["\\ln^2",12.81949,8.98335,0],
  ["\\exp^2",19.76395,8.14003,1.94444],
  ["\\log_{10}",21.38895,6.94444,2.44443],
  ["\\sin^\\theta",16.80208,9.06749,0],
  ["\\cos^{\\alpha+\\beta}",30.12071,8.49002,0]
];

await test(async(p,k,f,q)=>{
  const peak=[0,0,0];
  await mixedMath(p,q,rows,(actual,ref,why)=>{
    for(const [i,key] of ['width','above','below'].entries()){
      const diff=Math.abs(actual[key]-ref[key]);
      peak[i]=Math.max(peak[i],diff);
      assert.ok(diff<.08,why);
    }
  });
  if(process.env.RILLMARK_MATH_METRICS)console.log('Maximum errors in pt',peak);
});
console.log('Standalone trigonometric powers and log bases keep their TeX dimensions without an argument');
