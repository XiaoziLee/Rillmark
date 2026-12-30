import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// TeX Live 2026, amsmath in a 10pt article. Reference hbox dimensions
// in points for each textstyle expression, including its script space.
const rows=[
  ["\\frac{x_\\alpha}{1}",12.00131,7.11386,3.44841],
  ["\\frac{x_\\beta}{1}",11.64484,8.14719,3.44841],
  ["\\frac{x_\\gamma}{1}",11.51645,8.08607,3.44841],
  ["\\frac{x_\\delta}{1}",10.86702,7.17497,3.44841],
  ["\\frac{x_\\epsilon}{1}",10.50244,7.11386,3.44841],
  ["\\frac{x_\\varepsilon}{1}",10.808,7.11386,3.44841],
  ["\\frac{x_\\zeta}{1}",11.03282,8.14719,3.44841],
  ["\\frac{x_\\eta}{1}",11.3329,8.08607,3.44841],
  ["\\frac{x_\\theta}{1}",10.99377,7.17497,3.44841],
  ["\\frac{x_\\vartheta}{1}",11.7114,7.17497,3.44841],
  ["\\frac{x_\\iota}{1}",10.1836,7.11386,3.44841],
  ["\\frac{x_\\kappa}{1}",11.57251,7.11386,3.44841],
  ["\\frac{x_\\lambda}{1}",11.63615,7.17497,3.44841],
  ["\\frac{x_\\mu}{1}",11.68361,8.08607,3.44841],
  ["\\frac{x_\\nu}{1}",11.34796,7.11386,3.44841],
  ["\\frac{x_\\xi}{1}",10.85922,8.14719,3.44841],
  ["\\frac{x_\\pi}{1}",11.76984,7.11386,3.44841],
  ["\\frac{x_\\varpi}{1}",13.33237,7.11386,3.44841],
  ["\\frac{x_\\rho}{1}",11.06496,8.08607,3.44841],
  ["\\frac{x_\\varrho}{1}",11.06496,8.08607,3.44841],
  ["\\frac{x_\\sigma}{1}",11.68996,7.11386,3.44841],
  ["\\frac{x_\\varsigma}{1}",10.68994,7.59998,3.44841],
  ["\\frac{x_\\tau}{1}",11.4226,7.11386,3.44841],
  ["\\frac{x_\\upsilon}{1}",11.57248,7.11386,3.44841],
  ["\\frac{x_\\phi}{1}",11.6431,8.14719,3.44841],
  ["\\frac{x_\\varphi}{1}",12.02504,8.08607,3.44841],
  ["\\frac{x_\\chi}{1}",11.75769,8.08607,3.44841],
  ["\\frac{x_\\psi}{1}",12.26695,8.14719,3.44841],
  ["\\frac{x_\\omega}{1}",12.04587,7.11386,3.44841],
  ["\\frac{x_\\Gamma}{1}",11.58755,7.11386,3.44841],
  ["\\frac{x_\\Delta}{1}",12.92093,7.11386,3.44841],
  ["\\frac{x_\\Theta}{1}",12.5737,7.11386,3.44841],
  ["\\frac{x_\\Lambda}{1}",11.99036,7.11386,3.44841],
  ["\\frac{x_\\Xi}{1}",11.87923,7.11386,3.44841],
  ["\\frac{x_\\Pi}{1}",12.33759,7.11386,3.44841],
  ["\\frac{x_\\Sigma}{1}",12.22646,7.11386,3.44841],
  ["\\frac{x_\\Upsilon}{1}",12.5737,7.11386,3.44841],
  ["\\frac{x_\\Phi}{1}",12.22646,7.11386,3.44841],
  ["\\frac{x_\\Psi}{1}",12.5737,7.11386,3.44841],
  ["\\frac{x_\\Omega}{1}",12.22646,7.11386,3.44841],
  ["\\frac{1}{x_\\alpha}",12.00131,8.44843,4.44841],
  ["\\frac{x^\\alpha}{y^2}",12.00131,9.10788,4.80951],
  ["\\frac{x_{\\beta}}{x^{\\lambda}}",11.64484,8.14719,3.57217],
  ["\\frac{x^{n+\\alpha}}{2}",21.54428,10.28847,3.44841],
  ["\\left\\{\\frac{x^{n+\\alpha}}{2}\\right\\}",34.87766,11.50008,6.50009],
  ["\\frac{x_{i+\\alpha}}{y_{\\Omega}}",19.80814,7.94722,4.80951],
  ["\\frac{x_{\\mu\\nu}}{y_{\\alpha-\\beta}}",21.14902,8.08607,5.48174],
  ["\\frac{x_{\\Sigma+\\Gamma}}{y_{\\Delta+\\Omega}}",22.3725,7.94722,5.28177],
  ["\\frac{x_{\\gamma}^\\beta}{y_\\alpha^\\theta}",11.64484,12.56218,5.57216],
  ["\\frac{x_{\\delta}^2}{y_\\beta^2}",11.1657,11.33997,7.12654],
  ["\\frac{x_{\\beta}^\\alpha}{y^\\beta}",12.00131,11.24274,4.93327],
  ["\\frac{x_\\alpha^\\beta}{y_\\Gamma^\\delta}",12.00131,11.58997,6.33092]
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
console.log('Numerators, denominators and enclosing braces use TeX 5pt Greek characters, depth and script clearance');
