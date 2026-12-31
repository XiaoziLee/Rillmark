import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {fractionMetrics} from './helpers/fraction-metrics.mjs';
import {radicalInk} from './helpers/radical-ink.mjs';

// TeX Live 2026, 10pt article. Regenerate via tests/bench/verify-fractions.py.
const rows=[
  ["\\frac{f'}{n}",9.78896,10.25665,3.44841],
  ["\\frac{1}{f'}",9.78896,8.44843,4.80951],
  ["\\frac{x''}{n}",11.84448,9.7329,3.44841],
  ["\\frac{1}{x''}",11.84448,8.44843,3.44841],
  ["\\frac{y'''}{n}",13.82138,10.25665,3.44841],
  ["\\frac{1}{y'''}",13.82138,8.44843,4.80951],
  ["\\frac{F''''}{n}",17.86746,9.7329,3.44841],
  ["\\frac{1}{F''''}",17.86746,8.44843,3.44841],
  ["\\frac{f'(x)}{n}",20.57372,10.64555,3.44841],
  ["\\frac{1}{f'(x)}",20.57372,8.44843,5.19841],
  ["\\frac{y''(t)}{n}",20.88737,10.64555,3.44841],
  ["\\frac{1}{y''(t)}",20.88737,8.44843,5.19841],
  ["\\frac{\\theta'}{n}",9.12915,9.7329,3.44841],
  ["\\frac{1}{\\theta'}",9.12915,8.44843,3.44841],
  ["\\frac{\\Gamma''}{n}",12.25421,9.7329,3.44841],
  ["\\frac{1}{\\Gamma''}",12.25421,8.44843,3.44841],
  ["\\frac{\\delta'_i}{n}",9.20258,10.89554,3.44841],
  ["\\frac{1}{\\delta'_i}",9.20258,8.44843,5.72957],
  ["\\frac{x'_{i,j}}{n}",15.63011,11.86775,3.44841],
  ["\\frac{1}{x'_{i,j}}",15.63011,8.44843,6.70178],
  ["\\frac{x^\\prime}{n}",9.6396,9.7329,3.44841],
  ["\\frac{1}{x^\\prime}",9.6396,8.44843,3.44841],
  ["\\frac{y^{\\prime\\prime}}{n}",11.6165,10.25665,3.44841],
  ["\\frac{1}{y^{\\prime\\prime}}",11.6165,8.44843,4.80951],
  ["\\frac{x^{\\prime 2}}{n}",13.04243,10.17732,3.44841],
  ["\\frac{1}{x^{\\prime 2}}",13.04243,8.44843,3.44841],
  ["\\frac{x'^2}{n}",13.04243,10.17732,3.44841],
  ["\\frac{1}{x'^2}",13.04243,8.44843,3.44841],
  ["\\frac{\\sqrt{x'}}{n}",16.20908,10.54866,3.44841],
  ["\\frac{1}{\\sqrt{x'}}",16.20908,8.44843,5.43994],
  ["\\frac{\\sqrt{x_i''}}{n}",20.17784,13.49994,3.44841],
  ["\\frac{1}{\\sqrt{x_i''}}",20.17784,8.44843,8.49994],
  ["\\frac{x'+y''}{n}",24.99503,10.25665,3.44841],
  ["\\frac{1}{x'+y''}",24.99503,8.44843,4.80951],
  ["\\frac{f_i'}{n}",9.78896,10.89554,3.44841],
  ["\\frac{1}{f_i'}",9.78896,8.44843,5.72957],
  ["\\frac{x'_{i+1}}{n}",18.64438,11.7289,3.44841],
  ["\\frac{1}{x'_{i+1}}",18.64438,8.44843,6.56395],
  ["\\frac{2x'}{n}",13.62573,9.7329,3.44841],
  ["\\frac{1}{2x'}",13.62573,8.44843,3.44841]
];
await test(async(p,k,f,q)=>{
  await fractionMetrics(p,q,rows,true);
  const marks=await q('#paper mfrac').evaluateAll(ms=>ms.map(m=>
    [...m.querySelectorAll('.rm-frac-prime mo')].map(n=>n.textContent).join('')));
  for(const [i,[tex]] of rows.entries()){
    const order=tex.match(/'|\\prime/g).length;
    assert.equal(marks[i],'′'.repeat(order),tex);
  }
  await primeInk(q);
  const ink=await radicalInk(q,'primes',384,200,112);
  for(const [i,[tex]] of rows.entries()){
    const {bar,num,den,axis,top,low}=ink[i],why=JSON.stringify({tex,marks:ink[i]});
    assert.ok(Math.abs(axis-2.5)<.1&&bar[0]<bar[1],why);
    assert.ok(num[0]<num[1]&&num[1]+1<bar[0]&&bar[1]+1<den[0]&&den[0]<den[1],why);
    if(!tex.includes('\\sqrt'))continue;
    if(tex.includes('}{\\sqrt'))assert.ok(low[0]>bar[1]+1&&low[1]+1<den[0],why);
    else assert.ok(top[1]+1<num[0],why);
  }
},{width:1120,height:820});
console.log('Inline fraction primes match pdfTeX boxes and preserve visible clearance in prose and exported HTML');

// Measure the first four derivative orders both above and below the
// fraction bar. A correctly sized box can still hide a collapsed glyph.
async function primeInk(q){
  const boxes=await q('#paper mfrac').evaluateAll(async nodes=>{
    const board=document.createElement('div');
    board.id='small-derivatives';
    board.style.cssText='position:absolute;top:0;left:0;display:grid;grid-template-columns:repeat(2,440px);grid-auto-rows:210px;place-items:center;background:white;color:black;z-index:9999';
    for(const src of nodes.slice(0,8)){
      const m=src.closest('math').cloneNode(true);
      m.style.cssText='font-size:100px;color:black';
      for(const op of m.querySelectorAll('.rm-frac-prime mo'))op.style.color='red';
      board.append(m);
    }
    document.body.append(board);
    board.getBoundingClientRect();await document.fonts.ready;
    const start=board.getBoundingClientRect();
    return [...board.querySelectorAll('.rm-frac-prime')].map(el=>{
      const r=el.getBoundingClientRect();
      return {left:r.left-start.left,baseline:r.bottom-start.top};
    });
  });
  const panel=q('#small-derivatives');
  const picture=await panel.screenshot({scale:'css',animations:'disabled'});
  const actual=await panel.evaluate(async(el,{boxes,data})=>{
    el.remove();
    const img=new Image();img.src='data:image/png;base64,'+data;await img.decode();
    const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
    const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
    return boxes.map(({left,baseline},i)=>{
      const x0=i%2*440,y0=Math.floor(i/2)*210;
      const {data}=ctx.getImageData(x0,y0,440,210),xs=[],ys=[];
      for(let j=0;j<data.length;j+=4)if(data[j]>data[j+2]+90){
        xs.push(x0+j/4%440-left);
        ys.push(baseline-y0-Math.floor(j/4/440));
      }
      const gaps=[...new Set(xs)].sort((a,b)=>a-b).filter((x,j,all)=>j&&x>all[j-1]+1).length;
      const ink=[Math.min(...xs),Math.max(...xs)+1,Math.min(...ys)-1,Math.max(...ys)];
      return {gaps,extent:ink.map(n=>n/10)};
    });
  },{boxes,data:picture.toString('base64')});
  // TeX Live 2026, cmsy5, black baseline and red scriptscriptstyle
  // primes rasterized with dvipng at 2891 dpi (40 pixels per point).
  for(const [i,{gaps,extent}] of actual.entries()){
    const order=Math.floor(i/2)+1;
    assert.equal(gaps,order-1,rows[i][0]);
    const expected=[.45,1.85+(order-1)*2.20488,.2,2.8];
    extent.forEach((n,j)=>assert.ok(Math.abs(n-expected[j])<.22,JSON.stringify({i,extent,expected})));
  }
}
