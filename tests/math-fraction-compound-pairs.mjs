import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {fractionMetrics} from './helpers/fraction-metrics.mjs';
import {checkFractionPairs} from './helpers/fraction-pairs.mjs';
import {radicalInk} from './helpers/radical-ink.mjs';

// TeX Live 2026, 10pt article. Regenerate via tests/bench/verify-fractions.py.
const rows=[
  ["\\frac{x_i^{n+1}}{n}",20.38052,11.95895,3.44841],
  ["\\frac{1}{x_i^{n+1}}",20.38052,8.44843,6.95895],
  ["\\frac{x_{i+1}^2}{n}",18.64438,12.17332,3.44841],
  ["\\frac{1}{x_{i+1}^2}",18.64438,8.44843,6.84883],
  ["\\frac{x_{ij}^2}{n}",13.33842,12.31218,3.44841],
  ["\\frac{1}{x_{ij}^2}",13.33842,8.44843,6.98666],
  ["\\frac{x_{12}^{-3}}{n}",16.25429,11.84883,3.44841],
  ["\\frac{1}{x_{12}^{-3}}",16.25429,8.44843,6.84883],
  ["\\frac{x_{001}^{+02}}{n}",19.37936,11.84883,3.44841],
  ["\\frac{1}{x_{001}^{+02}}",19.37936,8.44843,6.84883],
  ["\\frac{x_{n+12}^{n-1}}{n}",23.78336,12.79333,3.44841],
  ["\\frac{1}{x_{n+12}^{n-1}}",23.78336,8.44843,7.79333],
  ["\\frac{x_{i-1}^{j+1}}{n}",19.21239,12.93219,3.44841],
  ["\\frac{1}{x_{i-1}^{j+1}}",19.21239,8.44843,7.93219],
  ["\\frac{T_{n+1}^{-1}}{n}",20.56906,12.79333,3.44841],
  ["\\frac{1}{T_{n+1}^{-1}}",20.56906,8.44843,7.79333],
  ["\\frac{f_{ij}^{12}}{n}",14.38974,12.31218,3.44841],
  ["\\frac{1}{f_{ij}^{12}}",14.38974,8.44843,6.98666],
  ["\\frac{f_{-1}^{n+1}}{n}",20.52988,12.79333,3.44841],
  ["\\frac{1}{f_{-1}^{n+1}}",20.52988,8.44843,7.79333],
  ["\\frac{\\sigma_i^{n+1}}{n}",20.7309,11.95895,3.44841],
  ["\\frac{1}{\\sigma_i^{n+1}}",20.7309,8.44843,6.95895],
  ["\\frac{\\tau_{j+12}^{-1}}{n}",21.76836,12.93219,3.44841],
  ["\\frac{1}{\\tau_{j+12}^{-1}}",21.76836,8.44843,7.93219],
  ["\\frac{\\Delta_{n-1}^{-2}}{n}",22.69302,12.79333,3.44841],
  ["\\frac{1}{\\Delta_{n-1}^{-2}}",22.69302,8.44843,7.79333],
  ["\\frac{\\theta_{i+1}^{12}}{n}",17.91866,12.17332,3.44841],
  ["\\frac{1}{\\theta_{i+1}^{12}}",17.91866,8.44843,6.84883],
  ["\\frac{\\beta_{ij}^{n+1}}{n}",20.73993,12.93117,3.44841],
  ["\\frac{1}{\\beta_{ij}^{n+1}}",20.73993,8.44843,7.93117],
  ["\\frac{10_{12}^{-3}}{n}",19.69182,11.84883,3.44841],
  ["\\frac{1}{10_{12}^{-3}}",19.69182,8.44843,6.84883],
  ["\\frac{(x+1)_{i+1}^2}{n}",35.01945,12.17332,3.44841],
  ["\\frac{1}{(x+1)_{i+1}^2}",35.01945,8.44843,6.84883],
  ["\\frac{|x|_{ij}^2}{n}",18.08842,12.31218,3.44841],
  ["\\frac{1}{|x|_{ij}^2}",18.08842,8.44843,6.98666],
  ["\\frac{\\sqrt{x_i^{n+1}}}{n}",28.71388,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{x_i^{n+1}}}",28.71388,8.44843,8.49994],
  ["\\frac{\\sqrt{f_{ij}^{12}}}{n}",22.7231,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{f_{ij}^{12}}}",22.7231,8.44843,8.49994],
  ["\\frac{\\sqrt{\\sigma_{n-1}^{-1}}}{n}",28.61864,16.04007,3.44841],
  ["\\frac{1}{\\sqrt{\\sigma_{n-1}^{-1}}}",28.61864,8.44843,11.04007],
  ["\\frac{\\sqrt{x^2+y_{ij}^2}}{n}",35.76912,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{x^2+y_{ij}^2}}",35.76912,8.44843,8.49994],
  ["\\frac{x_{i-1}^{n+1}}{x_{i+1}^{n-1}}",20.65828,12.79333,7.79333],
  ["\\frac{\\sqrt{\\sigma_i^{n+1}}}{\\tau_{j+12}^{-1}}",29.06425,13.49994,7.93219],
  ["\\frac{f_{ij}^{-1}}{\\sqrt{x_{-1}^{ij}}}",24.11543,12.93117,11.04007]
];
await test(async(p,k,f,q)=>{
  await fractionMetrics(p,q,rows,true);
  const all=await q('#paper .rm-frac-pair > msubsup').count();
  assert.equal(all,rows.reduce((sum,[tex])=>sum+tex.split('_').length-1,0));
  // TeX Live 2026. For each numerator and denominator, read the
  // \showbox0 script vbox shift, then subtract that shift and the
  // exponent height from the vbox height to recover the rise.
  const probes={
    'xin+1':()=>[2.28116,3.24446],
    ')i+12':d=>d?[2.28218,2.41111]:[1.99998,3.01779],
    '|ij2':d=>d?[2.28116,2.41111]:[1.99998,3.01779],
    'xi+12':d=>d?[2.28218,2.41111]:[1.99998,3.01779],
    'Tn+1−1':()=>[2.28218,3.24446],
    'fij12':d=>d?[2.28116,2.41111]:[1.99998,3.01779],
  };
  // Use the same four font sizes as the single-glyph probes.
  const subset=selector=>q(selector).filter({hasText:/^(xin\+1|xi\+12|Tn\+1−1|fij12|\)i\+12|\|ij2)$/});
  await checkFractionPairs(subset,16,(term,denom)=>probes[term](denom));
  // At 60px a stacked radical can occupy 96px above the baseline.
  const ink=await radicalInk(q,'compound-pairs',320,200,112);
  for(const [i,[tex]] of rows.entries()){
    const {bar,num,den,axis,top,low}=ink[i],why=JSON.stringify({tex,marks:ink[i]});
    assert.ok(Math.abs(axis-2.5)<.1&&bar[0]<bar[1],why);
    assert.ok(num[0]<num[1]&&num[1]+1<bar[0]&&bar[1]+1<den[0]&&den[0]<den[1],why);
    if(!tex.includes('\\sqrt'))continue;
    if(tex.includes('}{\\sqrt'))assert.ok(low[0]>bar[1]+1&&low[1]+1<den[0],why);
    else assert.ok(top[0]!=null&&top[1]+1<num[0],why);
  }
});
console.log('Paired compound indices and powers follow TeX script offsets in numerators, denominators and radicals');
