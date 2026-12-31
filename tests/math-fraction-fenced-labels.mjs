import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {fractionMetrics} from './helpers/fraction-metrics.mjs';
import {radicalInk} from './helpers/radical-ink.mjs';

// TeX Live 2026, 10pt article. Regenerate via tests/bench/verify-fractions.py.
const rows=[
  ["\\frac{f^{(n)}}{n}",17.40479,11.22887,3.44841],
  ["\\frac{1}{f^{(n)}}",17.40479,8.44843,5.21454],
  ["\\frac{f^{(n)}(x)}{n}",28.18954,11.61777,3.44841],
  ["\\frac{1}{f^{(n)}(x)}",28.18954,8.44843,5.60344],
  ["\\frac{g^{(2)}}{n}",15.872,11.22887,3.44841],
  ["\\frac{1}{g^{(2)}}",15.872,8.44843,5.21454],
  ["\\frac{F^{(k+1)}}{n}",26.87804,10.70511,3.44841],
  ["\\frac{1}{F^{(k+1)}}",26.87804,8.44843,3.85344],
  ["\\frac{x_{(i)}}{n}",15.51929,8.70276,3.44841],
  ["\\frac{1}{x_{(i)}}",15.51929,8.44843,6.03731],
  ["\\frac{x_{(j-1)}}{n}",24.90686,8.70276,3.44841],
  ["\\frac{1}{x_{(j-1)}}",24.90686,8.44843,6.03731],
  ["\\frac{x_{(i,j)}}{n}",21.04683,8.70276,3.44841],
  ["\\frac{1}{x_{(i,j)}}",21.04683,8.44843,6.03731],
  ["\\frac{x_i^{(n)}}{n}",17.25543,12.79224,3.44841],
  ["\\frac{1}{x_i^{(n)}}",17.25543,8.44843,7.79224],
  ["\\frac{x_{(i)}^2}{n}",15.51929,12.68211,3.44841],
  ["\\frac{1}{x_{(i)}^2}",15.51929,8.44843,7.68211],
  ["\\frac{x_{(i)}^{(n)}}{n}",17.25543,14.4599,3.44841],
  ["\\frac{1}{x_{(i)}^{(n)}}",17.25543,8.44843,9.4599],
  ["\\frac{x^{(\\alpha)}}{n}",17.41803,10.70511,3.44841],
  ["\\frac{1}{x^{(\\alpha)}}",17.41803,8.44843,3.85344],
  ["\\frac{x^{(n+1)}_k}{n}",25.79724,12.93211,3.44841],
  ["\\frac{1}{x^{(n+1)}_k}",25.79724,8.44843,7.93211],
  ["\\frac{x^{(q)}}{n}",16.32541,10.70511,3.44841],
  ["\\frac{1}{x^{(q)}}",16.32541,8.44843,3.85344],
  ["\\frac{f^{(n)}(0)}{n}",27.64095,11.61777,3.44841],
  ["\\frac{1}{f^{(n)}(0)}",27.64095,8.44843,5.60344],
  ["\\frac{f^{(k-1)}(a)}{n}",36.2796,11.61777,3.44841],
  ["\\frac{1}{f^{(k-1)}(a)}",36.2796,8.44843,5.60344],
  ["\\frac{\\sqrt{x^{(n)}}}{n}",23.8249,11.0365,3.44841],
  ["\\frac{1}{\\sqrt{x^{(n)}}}",23.8249,8.44843,5.43994],
  ["\\frac{x^{(0)}+y^{(2)}}{n}",36.01949,11.22887,3.44841],
  ["\\frac{1}{x^{(0)}+y^{(2)}}",36.01949,8.44843,5.21454],
  ["\\frac{\\sqrt{x_{(i)}}}{n}",22.08876,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{x_{(i)}}}",22.08876,8.44843,6.35342],
  ["\\frac{f^{(3)}(t)}{n}",25.6745,11.61777,3.44841],
  ["\\frac{1}{f^{(3)}(t)}",25.6745,8.44843,5.60344],
  ["\\frac{x^{(n)}_{k,j}}{n}",17.25543,13.90433,3.44841],
  ["\\frac{1}{x^{(n)}_{k,j}}",17.25543,8.44843,8.90433],
  ["\\frac{x_{(n-2)}}{n}",26.075,8.70276,3.44841],
  ["\\frac{1}{x_{(n-2)}}",26.075,8.44843,6.03731],
  ["\\frac{2f^{(n)}}{n}",21.39091,11.22887,3.44841],
  ["\\frac{1}{2f^{(n)}}",21.39091,8.44843,5.21454],
  ["\\frac{f^{(n)}(x)}{n!}",28.18954,11.61777,3.44841],
  ["\\frac{f^{(k)}(0)}{k!}",27.10852,11.61777,3.44841],
  ["\\frac{x^{[n]}}{n}",15.86655,10.70511,3.44841],
  ["\\frac{1}{x^{[n]}}",15.86655,8.44843,3.85344],
  ["\\frac{a_{[i]}}{n}",13.93332,8.70276,3.44841],
  ["\\frac{1}{a_{[i]}}",13.93332,8.44843,6.03731],
  ["\\frac{x^{[n+1]}}{n}",24.40836,10.70511,3.44841],
  ["\\frac{1}{x^{[n+1]}}",24.40836,8.44843,3.85344],
  ["\\frac{A_{[i,j]}}{n}",21.13713,10.47221,3.44841],
  ["\\frac{1}{A_{[i,j]}}",21.13713,8.44843,6.03731],
  ["\\frac{x_i^{[2]}}{n}",14.86539,12.79224,3.44841],
  ["\\frac{1}{x_i^{[2]}}",14.86539,8.44843,7.79224],
  ["\\frac{x_{[i]}^{(n)}}{n}",17.25543,14.4599,3.44841],
  ["\\frac{1}{x_{[i]}^{(n)}}",17.25543,8.44843,9.4599],
  ["\\frac{x_{(j)}^{[3]}}{n}",16.0873,14.4599,3.44841],
  ["\\frac{1}{x_{(j)}^{[3]}}",16.0873,8.44843,9.4599],
  ["\\frac{x^{[\\alpha]}}{n}",16.02914,10.70511,3.44841],
  ["\\frac{1}{x^{[\\alpha]}}",16.02914,8.44843,3.85344],
  ["\\frac{\\sqrt{x_{[n]}}}{n}",22.43602,10.43994,3.44841],
  ["\\frac{1}{\\sqrt{x_{[n]}}}",22.43602,8.44843,6.35342],
  ["\\frac{x^{[2]}+y^{[3]}}{n}",33.24171,11.22887,3.44841],
  ["\\frac{1}{x^{[2]}+y^{[3]}}",33.24171,8.44843,5.21454]
];
await test(async(p,k,f,q)=>{
  await fractionMetrics(p,q,rows,true);
  const labels=await q('#paper mfrac').evaluateAll(nodes=>nodes.map(m=>
    [...m.querySelectorAll('msup,msub,msubsup')].flatMap(s=>[...s.children].slice(1))
      .flatMap(script=>[...script.querySelectorAll('mo')].filter(node=>'()[]'.includes(node.textContent))
        .map(node=>[node.textContent,node.getAttribute('stretchy'),node.parentNode.getAttribute('width')]))));
  for(const [i,[tex]] of rows.entries()){
    const source=[...tex.matchAll(/[_^]\{([\[(])[^{}]+([)\]])\}/g)].flatMap(m=>[m[1],m[2]]);
    assert.ok(source.length>=2,tex);
    assert.deepEqual(labels[i],source.map(c=>[c,'false','()'.includes(c)?'0.54167em':'0.40278em']),tex);
  }
  const ink=await radicalInk(q,'fenced-labels',384,200,112);
  for(const [i,[tex]] of rows.entries()){
    const {bar,num,den,axis,top,low}=ink[i],why=JSON.stringify({tex,marks:ink[i]});
    assert.ok(Math.abs(axis-2.5)<.1&&bar[0]<bar[1],why);
    assert.ok(num[0]<num[1]&&num[1]+1<bar[0]&&bar[1]+1<den[0]&&den[0]<den[1],why);
    if(!tex.includes('\\sqrt'))continue;
    if(tex.includes('}{\\sqrt'))assert.ok(low[0]>bar[1]+1&&low[1]+1<den[0],why);
    else assert.ok(top[1]+1<num[0],why);
  }
},{width:1120,height:820});
console.log('Inline fraction fenced-labels match pdfTeX boxes and preserve visible clearance in prose and exported HTML');
