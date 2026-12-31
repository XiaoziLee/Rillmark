import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {fractionMetrics} from './helpers/fraction-metrics.mjs';
import {radicalInk} from './helpers/radical-ink.mjs';

// TeX Live 2026, 10pt article. Regenerate via tests/bench/verify-fractions.py.
const rows=[
  ["\\frac{A_{i,j}}{n}",17.1093,9.85553,3.44841],
  ["\\frac{1}{A_{i,j}}",17.1093,8.44843,5.42062],
  ["\\frac{x_{1,2}}{n}",16.53207,8.08607,3.44841],
  ["\\frac{1}{x_{1,2}}",16.53207,8.44843,5.42062],
  ["\\frac{T_{i,j,k}}{n}",21.63467,9.91664,3.44841],
  ["\\frac{1}{T_{i,j,k}}",21.63467,8.44843,5.48174],
  ["\\frac{x_{i+1,j-1}}{n}",32.99149,8.08607,3.44841],
  ["\\frac{1}{x_{i+1,j-1}}",32.99149,8.44843,5.42062],
  ["\\frac{x_{-i,+j}}{n}",26.18582,8.08607,3.44841],
  ["\\frac{1}{x_{-i,+j}}",26.18582,8.44843,5.42062],
  ["\\frac{x_{i,-2j}}{n}",24.44968,8.08607,3.44841],
  ["\\frac{1}{x_{i,-2j}}",24.44968,8.44843,5.42062],
  ["\\frac{x_{j,r,f}}{n}",22.10008,8.14719,3.44841],
  ["\\frac{1}{x_{j,r,f}}",22.10008,8.44843,5.48174],
  ["\\frac{x_{V,W,Y}}{n}",28.23705,8.09164,3.44841],
  ["\\frac{1}{x_{V,W,Y}}",28.23705,8.44843,5.4262],
  ["\\frac{x_{U,P,J}}{n}",25.47893,8.09164,3.44841],
  ["\\frac{1}{x_{U,P,J}}",25.47893,8.44843,5.4262],
  ["\\frac{x_{\\delta,\\tau,\\nu,\\sigma}}{n}",28.85675,8.14719,3.44841],
  ["\\frac{1}{x_{\\delta,\\tau,\\nu,\\sigma}}",28.85675,8.44843,5.48174],
  ["\\frac{a_{\\alpha,\\beta}}{n}",18.30603,8.14719,3.44841],
  ["\\frac{1}{a_{\\alpha,\\beta}}",18.30603,8.44843,5.48174],
  ["\\frac{x_{\\Gamma,\\Omega}}{n}",18.67097,8.08607,3.44841],
  ["\\frac{1}{x_{\\Gamma,\\Omega}}",18.67097,8.44843,5.42062],
  ["\\frac{A_{10,001}}{n}",28.21976,9.85553,3.44841],
  ["\\frac{1}{A_{10,001}}",28.21976,8.44843,5.42062],
  ["\\frac{x_{i,j}^2}{n}",15.63011,12.31218,3.44841],
  ["\\frac{1}{x_{i,j}^2}",15.63011,8.44843,6.98666],
  ["\\frac{x_{i,j}^{m,n}}{n}",20.27054,11.88943,3.44841],
  ["\\frac{1}{x_{i,j}^{m,n}}",20.27054,8.44843,6.88943],
  ["\\frac{\\sqrt{x_{i,j}^2}}{n}",23.96347,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{x_{i,j}^2}}",23.96347,8.44843,8.49994],
  ["\\frac{\\sqrt{x_{i,j}+y_{j,k}}}{n}",43.70985,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{x_{i,j}+y_{j,k}}}",43.70985,8.44843,8.49994],
  ["\\frac{|x|_{i,j}}{n}",20.38011,10.32219,3.44841],
  ["\\frac{1}{|x|_{i,j}}",20.38011,8.44843,5.42062],
  ["\\frac{A_{i,j}B_{j,k}}{n}",32.7034,9.91664,3.44841],
  ["\\frac{1}{A_{i,j}B_{j,k}}",32.7034,8.44843,5.48174]
];
await test(async(p,k,f,q)=>{
  await fractionMetrics(p,q,rows,true);
  const marks=await q('#paper mfrac').evaluateAll(ms=>ms.map(m=>[...m.querySelectorAll('mo')]
    .filter(n=>n.textContent===',').map(n=>[n.getAttribute('lspace'),n.getAttribute('rspace')])));
  for(const [i,[tex]] of rows.entries()){
    const count=tex.split(',').length-1;
    assert.deepEqual(marks[i],Array.from({length:count},()=>['0','0']),tex);
  }
  const ink=await radicalInk(q,'comma-indices',384,200,112);
  for(const [i,[tex]] of rows.entries()){
    const {bar,num,den,axis,top,low}=ink[i],why=JSON.stringify({tex,marks:ink[i]});
    assert.ok(Math.abs(axis-2.5)<.1&&bar[0]<bar[1],why);
    assert.ok(num[0]<num[1]&&num[1]+1<bar[0]&&bar[1]+1<den[0]&&den[0]<den[1],why);
    if(!tex.includes('\\sqrt'))continue;
    if(tex.includes('}{\\sqrt'))assert.ok(low[0]>bar[1]+1&&low[1]+1<den[0],why);
    else assert.ok(top[1]+1<num[0],why);
  }
},{width:1120,height:820});
console.log('Inline fraction comma-indices match pdfTeX boxes and preserve visible clearance in prose and exported HTML');
