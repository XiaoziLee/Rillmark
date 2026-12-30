import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {fractionMetrics} from './helpers/fraction-metrics.mjs';
import {radicalInk} from './helpers/radical-ink.mjs';

// TeX Live 2026, 10pt article. Regenerate via tests/bench/verify-fractions.py.
const rows=[
  ["\\frac{x^{-1}}{n}",16.25429,10.28847,3.44841],
  ["\\frac{1}{x^{-1}}",16.25429,8.44843,3.44841],
  ["\\frac{e^{-x}}{n}",16.0692,10.28847,3.44841],
  ["\\frac{1}{e^{-x}}",16.0692,8.44843,3.44841],
  ["\\frac{x^{+1}}{n}",15.97653,10.28847,3.44841],
  ["\\frac{1}{x^{+1}}",15.97653,8.44843,3.44841],
  ["\\frac{n^{-12}}{n}",20.06572,10.28847,3.44841],
  ["\\frac{1}{n^{-12}}",20.06572,8.44843,3.44841],
  ["\\frac{T^{+003}}{n}",24.04712,10.28847,3.44841],
  ["\\frac{1}{T^{+003}}",24.04712,8.44843,3.44841],
  ["\\frac{x_{-1}}{n}",16.25429,7.94722,3.44841],
  ["\\frac{1}{x_{-1}}",16.25429,8.44843,5.28177],
  ["\\frac{t_{+007}}{n}",21.26831,9.23889,3.44841],
  ["\\frac{1}{t_{+007}}",21.26831,8.44843,5.28177],
  ["\\frac{x_{i+12}}{n}",22.04721,7.94722,3.44841],
  ["\\frac{1}{x_{i+12}}",22.04721,8.44843,5.28177],
  ["\\frac{x_{n-012}}{n}",27.46394,7.94722,3.44841],
  ["\\frac{1}{x_{n-012}}",27.46394,8.44843,5.28177],
  ["\\frac{x_{123}}{n}",17.64322,7.11386,3.44841],
  ["\\frac{1}{x_{123}}",17.64322,8.44843,4.44841],
  ["\\frac{x^{123}}{n}",17.64322,10.17732,3.44841],
  ["\\frac{1}{x^{123}}",17.64322,8.44843,3.44841],
  ["\\frac{a_{007}}{n}",17.44614,7.11386,3.44841],
  ["\\frac{1}{a_{007}}",17.44614,8.44843,4.44841],
  ["\\frac{x^{12n}}{n}",18.64438,10.17732,3.44841],
  ["\\frac{1}{x^{12n}}",18.64438,8.44843,3.44841],
  ["\\frac{x^{2-11}}{n}",23.05995,10.28847,3.44841],
  ["\\frac{1}{x^{2-11}}",23.05995,8.44843,3.44841],
  ["\\frac{x^{-\\alpha}}{n}",17.41805,10.28847,3.44841],
  ["\\frac{1}{x^{-\\alpha}}",17.41805,8.44843,3.44841],
  ["\\frac{x_{-\\beta}}{n}",17.06157,8.14719,3.44841],
  ["\\frac{1}{x_{-\\beta}}",17.06157,8.44843,5.48174],
  ["\\frac{\\theta^{-1}}{n}",15.74384,10.28847,3.44841],
  ["\\frac{1}{\\theta^{-1}}",15.74384,8.44843,3.44841],
  ["\\frac{\\Delta_{+15}}{n}",21.41411,9.71667,3.44841],
  ["\\frac{1}{\\Delta_{+15}}",21.41411,8.44843,5.28177],
  ["\\frac{\\sqrt{x^{-1}}}{n}",22.82376,10.82645,3.44841],
  ["\\frac{1}{\\sqrt{x^{-1}}}",22.82376,8.44843,5.43994],
  ["\\frac{\\sqrt{n^{+10}}}{n}",26.35744,10.82645,3.44841],
  ["\\frac{1}{\\sqrt{n^{+10}}}",26.35744,8.44843,5.43994],
  ["\\frac{\\sqrt{a_{-12}}}{n}",26.02951,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{a_{-12}}}",26.02951,8.44843,5.97566],
  ["\\frac{\\sqrt{\\sigma_{n-12}}}{n}",30.7298,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{\\sigma_{n-12}}}",30.7298,8.44843,5.97566],
  ["\\frac{(x+y)^{-1}}{n}",32.94998,11.20113,3.44841],
  ["\\frac{1}{(x+y)^{-1}}",32.94998,8.44843,5.19841],
  ["\\frac{e^{-x}}{x^{-1}}",16.25429,10.28847,3.44841],
  ["\\frac{x_{n+10}}{x_{n-10}}",24.06111,7.94722,5.28177],
  ["\\frac{\\sqrt{t^{-1}+x_{-2}}}{1}",43.06697,13.49994,3.44841]
];
await test(async(p,k,f,q)=>{
  await fractionMetrics(p,q,rows,true);
  const labels=await q('#paper math').evaluateAll(ms=>ms.map(m=>
    [...m.querySelectorAll('.rm-frac-power, .rm-frac-index')].map(el=>el.querySelector('msup,msub').lastElementChild.textContent)));
  for(const [i,[tex]] of rows.entries()){
    assert.equal(labels[i].length,tex.match(/[_^]/g).length,tex);
    for(const token of tex.match(/\d{2,}/g)??[])assert.ok(labels[i].some(s=>s.includes(token)),tex);
    if(tex.includes('-'))assert.ok(labels[i].some(s=>s.includes('−')),tex);
  }
  const ink=await radicalInk(q,'signed-scripts',320);
  for(const [i,[tex]] of rows.entries()){
    const {bar,num,den,axis,top,low}=ink[i],why=JSON.stringify({tex,marks:ink[i]});
    assert.ok(Math.abs(axis-2.5)<.1&&bar[0]<bar[1],why);
    assert.ok(num[0]<num[1]&&num[1]+1<bar[0]&&bar[1]+1<den[0]&&den[0]<den[1],why);
    if(!tex.includes('\\sqrt'))continue;
    if(tex.startsWith('\\frac{1}'))assert.ok(low[0]>bar[1]+1&&low[1]+1<den[0],why);
    else assert.ok(top[0]!=null&&top[1]+1<num[0],why);
  }
});
console.log('Signed powers, numeric runs and offsets match TeX on either side of the fraction bar and inside roots');
