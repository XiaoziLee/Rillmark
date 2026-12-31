import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {fractionMetrics} from './helpers/fraction-metrics.mjs';
import {radicalInk} from './helpers/radical-ink.mjs';

// TeX Live 2026, 10pt article. Regenerate via tests/bench/verify-fractions.py.
const rows=[
  ["\\frac{e^{-i\\omega t}}{n}",22.20815,10.28847,3.44841],
  ["\\frac{1}{e^{-i\\omega t}}",22.20815,8.44843,3.44841],
  ["\\frac{e^{i\\omega t}}{n}",16.79141,10.28745,3.44841],
  ["\\frac{1}{e^{i\\omega t}}",16.79141,8.44843,3.44841],
  ["\\frac{e^{+i\\omega t}}{n}",21.93039,10.28847,3.44841],
  ["\\frac{1}{e^{+i\\omega t}}",21.93039,8.44843,3.44841],
  ["\\frac{e^{-2\\pi i t}}{n}",25.33495,10.28847,3.44841],
  ["\\frac{1}{e^{-2\\pi i t}}",25.33495,8.44843,3.44841],
  ["\\frac{e^{2\\pi i kx}}{n}",24.92982,10.42732,3.44841],
  ["\\frac{1}{e^{2\\pi i kx}}",24.92982,8.44843,3.57217],
  ["\\frac{e^{-0.25\\lambda t}}{n}",31.63077,10.42732,3.44841],
  ["\\frac{1}{e^{-0.25\\lambda t}}",31.63077,8.44843,3.57217],
  ["\\frac{e^{-\\Gamma kt}}{n}",22.95355,10.42732,3.44841],
  ["\\frac{1}{e^{-\\Gamma kt}}",22.95355,8.44843,3.57217],
  ["\\frac{e^{-i\\theta j}}{n}",21.5736,10.42732,3.44841],
  ["\\frac{1}{e^{-i\\theta j}}",21.5736,8.44843,3.57217],
  ["\\frac{e^{-i\\Omega t}}{n}",22.38873,10.35391,3.44841],
  ["\\frac{1}{e^{-i\\Omega t}}",22.38873,8.44843,3.49876],
  ["\\frac{x_{ijk}}{n}",17.20999,8.14719,3.44841],
  ["\\frac{1}{x_{ijk}}",17.20999,8.44843,5.48174],
  ["\\frac{T_{ijkl}}{n}",19.80017,9.91664,3.44841],
  ["\\frac{1}{T_{ijkl}}",19.80017,8.44843,5.48174],
  ["\\frac{A_{abcdefgh}}{n}",38.11401,9.91664,3.44841],
  ["\\frac{1}{A_{abcdefgh}}",38.11401,8.44843,5.48174],
  ["\\frac{a_{2n+1}}{n}",23.58627,7.94722,3.44841],
  ["\\frac{1}{a_{2n+1}}",23.58627,8.44843,5.28177],
  ["\\frac{x_{2n-1}}{n}",24.06111,7.94722,3.44841],
  ["\\frac{1}{x_{2n-1}}",24.06111,8.44843,5.28177],
  ["\\frac{b_{ij+1}}{n}",20.86217,9.93329,3.44841],
  ["\\frac{1}{b_{ij+1}}",20.86217,8.44843,5.42062],
  ["\\frac{a_{-ijk}}{n}",22.42964,8.14719,3.44841],
  ["\\frac{1}{a_{-ijk}}",22.42964,8.44843,5.48174],
  ["\\frac{a_{ijk}^{2}}{n}",17.01291,12.31218,3.44841],
  ["\\frac{1}{a_{ijk}^{2}}",17.01291,8.44843,7.12654],
  ["\\frac{x_{ijk}^{2n-1}}{n}",24.06111,13.07104,3.44841],
  ["\\frac{1}{x_{ijk}^{2n-1}}",24.06111,8.44843,8.07104],
  ["\\frac{\\sqrt{e^{-i\\omega t}}}{n}",28.77762,10.82645,3.44841],
  ["\\frac{1}{\\sqrt{e^{-i\\omega t}}}",28.77762,8.44843,5.43994],
  ["\\frac{\\sqrt{T_{ijk}^{2}}}{n}",25.73189,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{T_{ijk}^{2}}}",25.73189,8.44843,8.49994],
  ["\\frac{\\sqrt{x^2+y_{ijk}^2}}{n}",39.64069,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{x^2+y_{ijk}^2}}",39.64069,8.44843,8.49994],
  ["\\frac{|x|_{ijk}^2}{n}",21.95999,12.31218,3.44841],
  ["\\frac{1}{|x|_{ijk}^2}",21.95999,8.44843,7.12654],
  ["\\frac{|x|_{abcd}}{n}",26.16919,10.09998,3.44841],
  ["\\frac{1}{|x|_{abcd}}",26.16919,8.44843,5.19841],
  ["\\frac{x_{ijk}^{lmn}}{n}",20.3805,12.56218,3.44841],
  ["\\frac{1}{x_{ijk}^{lmn}}",20.3805,8.44843,7.37654],
  ["\\frac{e^{a-bc}}{n}",22.39679,10.42732,3.44841],
  ["\\frac{1}{e^{a-bc}}",22.39679,8.44843,3.57217]
];
await test(async(p,k,f,q)=>{
  await fractionMetrics(p,q,rows,true);
  const scripts=await q('#paper mfrac').evaluateAll(nodes=>nodes.map(m=>
    [...m.querySelectorAll('msup,msub,msubsup')].flatMap(node=>
      [...node.children].slice(1).map(child=>child.textContent))));
  const symbols={omega:'ω',Omega:'Ω',pi:'π',lambda:'λ',Gamma:'Γ',theta:'θ'};
  for(const [i,[tex]] of rows.entries()){
    const expected=[...tex.matchAll(/[_^]\{([^{}]+)\}/g)]
      .map(m=>m[1].replace(/\\([a-zA-Z]+)/g,(_,name)=>symbols[name]).replaceAll(' ','').replace('-','−'));
    for(const label of expected)assert.ok(scripts[i].includes(label),tex+' '+scripts[i]);
  }
  const ink=await radicalInk(q,'long-scripts',384,200,112);
  for(const [i,[tex]] of rows.entries()){
    const {bar,num,den,axis,top,low}=ink[i],why=JSON.stringify({tex,marks:ink[i]});
    assert.ok(Math.abs(axis-2.5)<.1&&bar[0]<bar[1],why);
    assert.ok(num[0]<num[1]&&num[1]+1<bar[0]&&bar[1]+1<den[0]&&den[0]<den[1],why);
    if(!tex.includes('\\sqrt'))continue;
    if(tex.includes('}{\\sqrt'))assert.ok(low[0]>bar[1]+1&&low[1]+1<den[0],why);
    else assert.ok(top[0]!=null&&top[1]+1<num[0],why);
  }
});
console.log('Multi-factor powers and tensor indices preserve order, TeX dimensions and fraction clearance');
