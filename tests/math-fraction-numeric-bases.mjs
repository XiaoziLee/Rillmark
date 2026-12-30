import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {fractionMetrics} from './helpers/fraction-metrics.mjs';
import {radicalInk} from './helpers/radical-ink.mjs';

// TeX Live 2026, 10pt article. Regenerate via tests/bench/verify-fractions.py.
const rows=[
  ["\\frac{10^{-3}}{n}",19.69182,10.28847,3.44841],
  ["\\frac{1}{10^{-3}}",19.69182,8.44843,3.44841],
  ["\\frac{10^6}{n}",14.27509,10.17732,3.44841],
  ["\\frac{1}{10^6}",14.27509,8.44843,3.44841],
  ["\\frac{10^{-12}}{n}",23.09465,10.28847,3.44841],
  ["\\frac{1}{10^{-12}}",23.09465,8.44843,3.44841],
  ["\\frac{10^{+03}}{n}",22.8169,10.28847,3.44841],
  ["\\frac{1}{10^{+03}}",22.8169,8.44843,3.44841],
  ["\\frac{1.50^2}{n}",20.63622,10.17732,3.44841],
  ["\\frac{1}{1.50^2}",20.63622,8.44843,3.44841],
  ["\\frac{0.01^{-1}}{n}",26.05295,10.28847,3.44841],
  ["\\frac{1}{0.01^{-1}}",26.05295,8.44843,3.44841],
  ["\\frac{100^{n+1}}{n}",27.80418,10.28847,3.44841],
  ["\\frac{1}{100^{n+1}}",27.80418,8.44843,3.44841],
  ["\\frac{16_{10}}{n}",17.67792,8.61108,3.44841],
  ["\\frac{1}{16_{10}}",17.67792,8.44843,4.44841],
  ["\\frac{007_2}{n}",18.26122,8.61108,3.44841],
  ["\\frac{1}{007_2}",18.26122,8.44843,4.44841],
  ["\\frac{10_2^3}{n}",14.27509,11.33997,3.44841],
  ["\\frac{1}{10_2^3}",14.27509,8.44843,5.90433],
  ["\\frac{10^{-\\alpha}}{n}",20.85558,10.28847,3.44841],
  ["\\frac{1}{10^{-\\alpha}}",20.85558,8.44843,3.44841],
  ["\\frac{1.20\\times10^{-3}}{n}",40.27522,10.28847,3.44841],
  ["\\frac{1}{1.20\\times10^{-3}}",40.27522,8.44843,4.28175],
  ["\\frac{2.00\\cdot10^8}{n}",30.98347,10.17732,3.44841],
  ["\\frac{1}{2.00\\cdot10^8}",30.98347,8.44843,3.44841],
  ["\\frac{10^{-3}x}{n}",24.22655,10.28847,3.44841],
  ["\\frac{1}{10^{-3}x}",24.22655,8.44843,3.44841],
  ["\\frac{3.14^{2n}}{n}",25.0402,10.17732,3.44841],
  ["\\frac{1}{3.14^{2n}}",25.0402,8.44843,3.44841],
  ["\\frac{(10^{-3}+x)}{n}",36.6155,11.20113,3.44841],
  ["\\frac{1}{(10^{-3}+x)}",36.6155,8.44843,5.19841],
  ["\\frac{\\sqrt{10^{-3}}}{n}",26.26129,10.82645,3.44841],
  ["\\frac{1}{\\sqrt{10^{-3}}}",26.26129,8.44843,5.43994],
  ["\\frac{\\sqrt{1+10^{-6}}}{n}",36.38634,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{1+10^{-6}}}",36.38634,8.44843,5.43994],
  ["\\frac{\\sqrt{10_2^3}}{n}",22.60844,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{10_2^3}}",22.60844,8.44843,8.49994],
  ["\\frac{\\sqrt{1.50^2+2.00^2}}{n}",51.58083,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{1.50^2+2.00^2}}",51.58083,8.44843,5.43994],
  ["\\frac{1.20\\times10^{-03}}{0.50^{+10}}",43.67805,10.28847,3.44841],
  ["\\frac{10_2^3}{\\sqrt{10^{-6}}}",26.26129,11.33997,5.43994],
  ["\\frac{10^{-6}}{10^{-3}}",19.69182,10.28847,3.44841]
];
await test(async(p,k,f,q)=>{
  await fractionMetrics(p,q,rows,true);
  const scripts=await q('#paper math').evaluateAll(ms=>ms.map(m=>{
    const tokens=[...m.querySelectorAll('.rm-frac-power, .rm-frac-index, .rm-frac-pair')];
    return tokens.map(t=>t.querySelector('msup,msub,msubsup').firstElementChild.querySelector('mn')?.textContent);
  }));
  for(const [i,[tex]] of rows.entries()){
    const bases=[...tex.matchAll(/(?<![_^\d.])(\d+(?:\.\d+)?)(?=[_^])/g)].map(m=>m[1]);
    assert.deepEqual(scripts[i],bases,tex);
  }
  const ink=await radicalInk(q,'numeric-bases',320);
  for(const [i,[tex]] of rows.entries()){
    const {bar,num,den,axis,top,low}=ink[i],why=JSON.stringify({tex,marks:ink[i]});
    assert.ok(Math.abs(axis-2.5)<.1&&bar[0]<bar[1],why);
    assert.ok(num[0]<num[1]&&num[1]+1<bar[0]&&bar[1]+1<den[0]&&den[0]<den[1],why);
    if(!tex.includes('\\sqrt'))continue;
    if(tex.includes('}{\\sqrt'))assert.ok(low[0]>bar[1]+1&&low[1]+1<den[0],why);
    else assert.ok(top[0]!=null&&top[1]+1<num[0],why);
  }
});
console.log('Scientific notation and scripted decimal bases retain every digit, TeX advance and fraction clearance');
