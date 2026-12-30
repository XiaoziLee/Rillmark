import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {fractionMetrics} from './helpers/fraction-metrics.mjs';
import {radicalInk} from './helpers/radical-ink.mjs';

// TeX Live 2026, 10pt article. Regenerate via tests/bench/verify-fractions.py.
const rows=[
  ["\\frac{x^{0.5}}{n}",16.53207,10.17732,3.44841],
  ["\\frac{1}{x^{0.5}}",16.53207,8.44843,3.44841],
  ["\\frac{x^{-1.25}}{n}",25.35164,10.28847,3.44841],
  ["\\frac{1}{x^{-1.25}}",25.35164,8.44843,3.44841],
  ["\\frac{x_{+0.50}}{n}",25.07388,7.94722,3.44841],
  ["\\frac{1}{x_{+0.50}}",25.07388,8.44843,5.28177],
  ["\\frac{a_{0.125}}{n}",23.14066,7.11386,3.44841],
  ["\\frac{1}{a_{0.125}}",23.14066,8.44843,4.44841],
  ["\\frac{\\sigma_i^{1.2}}{n}",16.88245,11.33997,3.44841],
  ["\\frac{1}{\\sigma_i^{1.2}}",16.88245,8.44843,6.01445],
  ["\\frac{x_i^{-0.5}}{n}",21.9488,11.95895,3.44841],
  ["\\frac{1}{x_i^{-0.5}}",21.9488,8.44843,6.95895],
  ["\\frac{f_{i+0.5}}{n}",23.70352,9.79443,3.44841],
  ["\\frac{1}{f_{i+0.5}}",23.70352,8.44843,5.28177],
  ["\\frac{a_{j-1.25}}{n}",28.39041,8.08607,3.44841],
  ["\\frac{1}{a_{j-1.25}}",28.39041,8.44843,5.42062],
  ["\\frac{10^{-2.5}}{n}",25.38634,10.28847,3.44841],
  ["\\frac{1}{10^{-2.5}}",25.38634,8.44843,3.44841],
  ["\\frac{0.25^{2.00}}{n}",29.73357,10.17732,3.44841],
  ["\\frac{1}{0.25^{2.00}}",29.73357,8.44843,3.44841],
  ["\\frac{E_{0.0}^{+0.00}}{n}",26.79472,11.84883,3.44841],
  ["\\frac{1}{E_{0.0}^{+0.00}}",26.79472,8.44843,6.84883],
  ["\\frac{\\alpha^{0.5}}{n}",17.1961,10.17732,3.44841],
  ["\\frac{1}{\\alpha^{0.5}}",17.1961,8.44843,3.44841],
  ["\\frac{\\sqrt{x^{0.5}}}{n}",23.10155,10.77087,3.44841],
  ["\\frac{1}{\\sqrt{x^{0.5}}}",23.10155,8.44843,5.43994],
  ["\\frac{\\sqrt{10^{-0.5}}}{n}",31.95581,10.82645,3.44841],
  ["\\frac{1}{\\sqrt{10^{-0.5}}}",31.95581,8.44843,5.43994],
  ["\\frac{\\sqrt{\\sigma_i^{1.2}}}{n}",25.2158,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{\\sigma_i^{1.2}}}",25.2158,8.44843,8.49994],
  ["\\frac{(a+b)^{0.5}}{n}",32.2406,11.08998,3.44841],
  ["\\frac{1}{(a+b)^{0.5}}",32.2406,8.44843,5.19841],
  ["\\frac{x^{1.2}y^{-0.25}}{n}",39.25574,10.81223,3.44841],
  ["\\frac{1}{x^{1.2}y^{-0.25}}",39.25574,8.44843,4.80951],
  ["\\frac{\\theta_{0.50}}{n}",19.20918,8.96107,3.44841],
  ["\\frac{1}{\\theta_{0.50}}",19.20918,8.44843,4.44841],
  ["\\frac{\\sqrt{a_{0.5}}}{n}",22.90446,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{a_{0.5}}}",22.90446,8.44843,5.55898],
  ["\\frac{\\sqrt{a^{0.5}+1}}{n}",33.02951,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{a^{0.5}+1}}",33.02951,8.44843,5.43994]
];
await test(async(p,k,f,q)=>{
  await fractionMetrics(p,q,rows,true);
  const numbers=await q('#paper mfrac').evaluateAll(nodes=>nodes.map(m=>
    [...m.querySelectorAll('.rm-frac-index msub mn, .rm-frac-power msup mn, .rm-frac-pair msubsup mn')]
      .map(n=>n.textContent).filter(s=>s.includes('.'))));
  assert.deepEqual(numbers,rows.map(([tex])=>tex.match(/\d+\.\d+/g)));
  const ink=await radicalInk(q,'decimal-scripts',320,200,112);
  for(const [i,[tex]] of rows.entries()){
    const {bar,num,den,axis,top,low}=ink[i],why=JSON.stringify({tex,marks:ink[i]});
    assert.ok(Math.abs(axis-2.5)<.1&&bar[0]<bar[1],why);
    assert.ok(num[0]<num[1]&&num[1]+1<bar[0]&&bar[1]+1<den[0]&&den[0]<den[1],why);
    if(!tex.includes('\\sqrt'))continue;
    if(tex.includes('}{\\sqrt'))assert.ok(low[0]>bar[1]+1&&low[1]+1<den[0],why);
    else assert.ok(top[0]!=null&&top[1]+1<num[0],why);
  }
});
console.log("Decimal powers and indices keep their digits, script size and TeX fraction metrics");
