import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {fractionMetrics} from './helpers/fraction-metrics.mjs';
import {radicalInk} from './helpers/radical-ink.mjs';

// TeX Live 2026, 10pt article. Regenerate via tests/bench/verify-fractions.py.
const rows=[
  ["\\frac{e^{-2x}}{n}",19.47203,10.28847,3.44841],
  ["\\frac{1}{e^{-2x}}",19.47203,8.44843,3.44841],
  ["\\frac{e^{+0.5t}}{n}",23.74875,10.28847,3.44841],
  ["\\frac{1}{e^{+0.5t}}",23.74875,8.44843,3.44841],
  ["\\frac{e^{-i\\theta}}{n}",18.33774,10.42732,3.44841],
  ["\\frac{1}{e^{-i\\theta}}",18.33774,8.44843,3.57217],
  ["\\frac{e^{-i\\pi}}{n}",19.1138,10.28847,3.44841],
  ["\\frac{1}{e^{-i\\pi}}",19.1138,8.44843,3.44841],
  ["\\frac{e^{-12j}}{n}",22.15236,10.28847,3.44841],
  ["\\frac{1}{e^{-12j}}",22.15236,8.44843,3.44841],
  ["\\frac{e^{-0.50x}}{n}",28.56938,10.28847,3.44841],
  ["\\frac{1}{e^{-0.50x}}",28.56938,8.44843,3.44841],
  ["\\frac{e^{-\\lambda t}}{n}",19.13058,10.42732,3.44841],
  ["\\frac{1}{e^{-\\lambda t}}",19.13058,8.44843,3.57217],
  ["\\frac{e^{-t\\omega}}{n}",19.5403,10.28847,3.44841],
  ["\\frac{1}{e^{-t\\omega}}",19.5403,8.44843,3.44841],
  ["\\frac{e^{+ix}}{n}",18.45929,10.28847,3.44841],
  ["\\frac{1}{e^{+ix}}",18.45929,8.44843,3.44841],
  ["\\frac{e^{+i\\phi}}{n}",18.7093,10.42732,3.44841],
  ["\\frac{1}{e^{+i\\phi}}",18.7093,8.44843,3.57217],
  ["\\frac{e^{-\\Gamma t}}{n}",19.08199,10.35391,3.44841],
  ["\\frac{1}{e^{-\\Gamma t}}",19.08199,8.44843,3.49876],
  ["\\frac{a_{-2x}}{n}",20.01556,7.94722,3.44841],
  ["\\frac{1}{a_{-2x}}",20.01556,8.44843,5.28177],
  ["\\frac{a_{-12j}}{n}",22.69589,8.08607,3.44841],
  ["\\frac{1}{a_{-12j}}",22.69589,8.44843,5.42062],
  ["\\frac{a_{-i\\theta}}{n}",18.88127,8.00833,3.44841],
  ["\\frac{1}{a_{-i\\theta}}",18.88127,8.44843,5.34288],
  ["\\frac{T_{-12j}^{+0.5t}}{n}",25.75429,12.93219,3.44841],
  ["\\frac{1}{T_{-12j}^{+0.5t}}",25.75429,8.44843,7.93219],
  ["\\frac{x_i^{-2x}}{n}",20.21265,11.95895,3.44841],
  ["\\frac{1}{x_i^{-2x}}",20.21265,8.44843,6.95895],
  ["\\frac{\\sigma_i^{-0.5t}}{n}",25.1175,11.95895,3.44841],
  ["\\frac{1}{\\sigma_i^{-0.5t}}",25.1175,8.44843,6.95895],
  ["\\frac{\\sqrt{e^{-2x}}}{n}",26.0415,10.82645,3.44841],
  ["\\frac{1}{\\sqrt{e^{-2x}}}",26.0415,8.44843,5.43994],
  ["\\frac{\\sqrt{e^{-i\\theta}}}{n}",24.90721,10.89587,3.44841],
  ["\\frac{1}{\\sqrt{e^{-i\\theta}}}",24.90721,8.44843,5.43994],
  ["\\frac{\\sqrt{x_i^{-0.5t}}}{n}",33.10048,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{x_i^{-0.5t}}}",33.10048,8.44843,8.49994],
  ["\\frac{\\sqrt{1+e^{-2x}}}{n}",36.16655,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{1+e^{-2x}}}",36.16655,8.44843,5.43994],
  ["\\frac{(x+y)^{-2t}}{n}",35.7683,11.20113,3.44841],
  ["\\frac{1}{(x+y)^{-2t}}",35.7683,8.44843,5.19841],
  ["\\frac{10^{-2t}}{n}",22.51013,10.28847,3.44841],
  ["\\frac{1}{10^{-2t}}",22.51013,8.44843,3.44841],
  ["\\frac{e^{2-x}}{n}",19.47203,10.28847,3.44841],
  ["\\frac{1}{e^{2-x}}",19.47203,8.44843,3.44841]
];
await test(async(p,k,f,q)=>{
  await fractionMetrics(p,q,rows,true);
  const order=await q('#paper mfrac').evaluateAll(nodes=>nodes.map(m=>
    [...m.querySelectorAll('.rm-frac-power msup,.rm-frac-pair msubsup,.rm-frac-index msub')]
      .flatMap(node=>[...node.children].slice(1).map(child=>child.textContent)).filter(text=>/[+−]/.test(text))));
  const symbols={theta:'θ',phi:'ϕ',Gamma:'Γ',lambda:'λ',pi:'π',omega:'ω'};
  assert.deepEqual(order,rows.map(([tex])=>Array.from(tex.matchAll(/[_^]\{([^{}]+)\}/g),m=>
    m[1].replaceAll(' ','').replace('-','−').replace(/\\(\w+?)(?=t?$)/g,(_,name)=>symbols[name]))));
  const ink=await radicalInk(q,'signed-products',320,200,112);
  for(const [i,[tex]] of rows.entries()){
    const {bar,num,den,axis,top,low}=ink[i],why=JSON.stringify({tex,marks:ink[i]});
    assert.ok(Math.abs(axis-2.5)<.1&&bar[0]<bar[1],why);
    assert.ok(num[0]<num[1]&&num[1]+1<bar[0]&&bar[1]+1<den[0]&&den[0]<den[1],why);
    if(!tex.includes('\\sqrt'))continue;
    if(tex.includes('}{\\sqrt'))assert.ok(low[0]>bar[1]+1&&low[1]+1<den[0],why);
    else assert.ok(top[0]!=null&&top[1]+1<num[0],why);
  }
});
console.log("Prefix signs stay ahead of both factors across fraction rules, paired scripts and square roots");
