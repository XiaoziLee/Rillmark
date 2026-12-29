import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {measuredGrid} from './helpers/measured-grid.mjs';

// TeX Live 2026, 10pt article with amsmath. Width, height, depth and
// row ascents/descents of each display matrix, obtained by reading the
// alignment boxes in \tracingoutput=1 (one run per unfenced grid).
const rows=[
  ["\\begin{matrix}\\frac12&\\frac13\\\\\\frac14&\\frac15\\end{matrix}",22.77225,14.54846,9.54846,[[8.44843,3.60004],[8.44843,3.60004]]],
  ["\\begin{matrix}\\frac1x&0\\\\0&\\frac1y\\end{matrix}",23.64146,15.1532,10.1532,[[8.44843,3.60004],[8.44843,4.80951]]],
  ["\\begin{matrix}\\frac{a}{b}&1\\\\0&\\frac{c}{d}\\end{matrix}",23.3005,14.5,9.5,[[8.39996,3.60004],[8.39996,3.60004]]],
  ["\\begin{matrix}\\frac{1}{1+x^2}&x\\\\0&\\frac12\\end{matrix}",37.34872,14.88933,9.88931,[[8.44843,4.28175],[8.44843,3.60004]]],
  ["\\begin{matrix}\\frac{1}{1-x^2}&0\\\\0&\\frac{1}{1+x^2}\\end{matrix}",52.0363,15.23018,10.23018,[[8.44843,4.28175],[8.44843,4.28175]]],
  ["\\begin{matrix}\\frac{x}{y}&1\\\\\\frac{1}{y}&0\\end{matrix}",21.93474,15.7337,10.7337,[[8.39996,4.80951],[8.44843,4.80951]]],
  ["\\begin{matrix}\\frac{1}{i}&0\\\\0&\\frac{1}{j}\\end{matrix}",22.77225,15.1532,10.1532,[[8.44843,3.60004],[8.44843,4.80951]]],
  ["\\begin{matrix}\\frac{1}{2}&x\\\\1&\\frac{1}{2}\\end{matrix}",22.77225,14.54846,9.54846,[[8.44843,3.60004],[8.44843,3.60004]]],
  ["\\begin{matrix}\\frac{x+1}{2}&x\\\\1&\\frac{1}{x+1}\\end{matrix}",44.11954,14.88933,9.88931,[[8.44843,3.60004],[8.44843,4.28175]]],
  ["\\begin{matrix}\\frac{a}{b}\\\\\\frac{c}{d}\\end{matrix}",6.73764,14.5,9.5,[[8.39996,3.60004],[8.39996,3.60004]]],
  ["\\begin{matrix}\\frac{1}{2}\\\\1\\end{matrix}",6.38612,14.52423,9.52423,[[8.44843,3.60004],[8.39996,3.60004]]],
  ["\\begin{matrix}1&0&\\frac12\\\\0&1&\\frac13\\end{matrix}",36.38615,14.54846,9.54846,[[8.44843,3.60004],[8.44843,3.60004]]],
  ["\\begin{matrix}\\frac{x^2}{2}&0\\\\0&1\\end{matrix}",25.83757,15.38869,10.38867,[[10.17732,3.60004],[8.39996,3.60004]]],
  ["\\begin{matrix}\\frac{a_i}{b_j}&1\\\\0&\\frac12\\end{matrix}",26.29161,15.43452,10.43452,[[8.39996,5.42062],[8.44843,3.60004]]],
  ["\\begin{matrix}\\frac{1}{2}&\\frac{x}{2}\\\\\\frac{1}{2}&\\frac{x}{2}\\end{matrix}",23.32085,14.54846,9.54846,[[8.44843,3.60004],[8.44843,3.60004]]],
  ["\\begin{pmatrix}\\frac12&\\frac13\\\\\\frac14&\\frac15\\end{pmatrix}",37.49454,14.54846,9.54846,[[8.44843,3.60004],[8.44843,3.60004]]],
  ["\\begin{pmatrix}\\frac1x&0\\\\0&\\frac1y\\end{pmatrix}",38.36375,15.1532,10.1532,[[8.44843,3.60004],[8.44843,4.80951]]],
  ["\\begin{pmatrix}\\frac{a}{b}&1\\\\0&\\frac{c}{d}\\end{pmatrix}",38.0228,14.5001,9.50012,[[8.39996,3.60004],[8.39996,3.60004]]],
  ["\\begin{pmatrix}\\frac{1}{1+x^2}&x\\\\0&\\frac12\\end{pmatrix}",52.07101,14.88933,9.88931,[[8.44843,4.28175],[8.44843,3.60004]]],
  ["\\begin{pmatrix}\\frac{1}{1-x^2}&0\\\\0&\\frac{1}{1+x^2}\\end{pmatrix}",66.75859,15.23018,10.23018,[[8.44843,4.28175],[8.44843,4.28175]]],
  ["\\begin{pmatrix}\\frac{x}{y}&1\\\\\\frac{1}{y}&0\\end{pmatrix}",36.65703,15.7337,10.7337,[[8.39996,4.80951],[8.44843,4.80951]]],
  ["\\begin{pmatrix}\\frac{1}{i}&0\\\\0&\\frac{1}{j}\\end{pmatrix}",37.49454,15.1532,10.1532,[[8.44843,3.60004],[8.44843,4.80951]]],
  ["\\begin{pmatrix}\\frac{1}{2}&x\\\\1&\\frac{1}{2}\\end{pmatrix}",37.49454,14.54846,9.54846,[[8.44843,3.60004],[8.44843,3.60004]]],
  ["\\begin{pmatrix}\\frac{x+1}{2}&x\\\\1&\\frac{1}{x+1}\\end{pmatrix}",58.84183,14.88933,9.88931,[[8.44843,3.60004],[8.44843,4.28175]]],
  ["\\begin{pmatrix}\\frac{a}{b}\\\\\\frac{c}{d}\\end{pmatrix}",21.45993,14.5001,9.50012,[[8.39996,3.60004],[8.39996,3.60004]]],
  ["\\begin{pmatrix}\\frac{1}{2}\\\\1\\end{pmatrix}",21.10841,14.52423,9.52423,[[8.44843,3.60004],[8.39996,3.60004]]],
  ["\\begin{pmatrix}1&0&\\frac12\\\\0&1&\\frac13\\end{pmatrix}",51.10844,14.54846,9.54846,[[8.44843,3.60004],[8.44843,3.60004]]],
  ["\\begin{pmatrix}\\frac{x^2}{2}&0\\\\0&1\\end{pmatrix}",40.55986,15.38869,10.38867,[[10.17732,3.60004],[8.39996,3.60004]]],
  ["\\begin{pmatrix}\\frac{a_i}{b_j}&1\\\\0&\\frac12\\end{pmatrix}",41.0139,15.43452,10.43452,[[8.39996,5.42062],[8.44843,3.60004]]],
  ["\\begin{pmatrix}\\frac{1}{2}&\\frac{x}{2}\\\\\\frac{1}{2}&\\frac{x}{2}\\end{pmatrix}",38.04314,14.54846,9.54846,[[8.44843,3.60004],[8.44843,3.60004]]],
  ["\\begin{bmatrix}\\frac12&\\frac13\\\\\\frac14&\\frac15\\end{bmatrix}",33.32785,14.54846,9.54846,[[8.44843,3.60004],[8.44843,3.60004]]],
  ["\\begin{bmatrix}\\frac1x&0\\\\0&\\frac1y\\end{bmatrix}",34.19707,15.1532,10.1532,[[8.44843,3.60004],[8.44843,4.80951]]],
  ["\\begin{bmatrix}\\frac{a}{b}&1\\\\0&\\frac{c}{d}\\end{bmatrix}",33.85611,14.5001,9.50012,[[8.39996,3.60004],[8.39996,3.60004]]],
  ["\\begin{bmatrix}\\frac{1}{1+x^2}&x\\\\0&\\frac12\\end{bmatrix}",47.90433,14.88933,9.88931,[[8.44843,4.28175],[8.44843,3.60004]]],
  ["\\begin{bmatrix}\\frac{1}{1-x^2}&0\\\\0&\\frac{1}{1+x^2}\\end{bmatrix}",62.5919,15.23018,10.23018,[[8.44843,4.28175],[8.44843,4.28175]]],
  ["\\begin{bmatrix}\\frac{x}{y}&1\\\\\\frac{1}{y}&0\\end{bmatrix}",32.49034,15.7337,10.7337,[[8.39996,4.80951],[8.44843,4.80951]]],
  ["\\begin{bmatrix}\\frac{1}{i}&0\\\\0&\\frac{1}{j}\\end{bmatrix}",33.32785,15.1532,10.1532,[[8.44843,3.60004],[8.44843,4.80951]]],
  ["\\begin{bmatrix}\\frac{1}{2}&x\\\\1&\\frac{1}{2}\\end{bmatrix}",33.32785,14.54846,9.54846,[[8.44843,3.60004],[8.44843,3.60004]]],
  ["\\begin{bmatrix}\\frac{x+1}{2}&x\\\\1&\\frac{1}{x+1}\\end{bmatrix}",54.67514,14.88933,9.88931,[[8.44843,3.60004],[8.44843,4.28175]]],
  ["\\begin{bmatrix}\\frac{a}{b}\\\\\\frac{c}{d}\\end{bmatrix}",17.29324,14.5001,9.50012,[[8.39996,3.60004],[8.39996,3.60004]]],
  ["\\begin{bmatrix}\\frac{1}{2}\\\\1\\end{bmatrix}",16.94173,14.52423,9.52423,[[8.44843,3.60004],[8.39996,3.60004]]],
  ["\\begin{bmatrix}1&0&\\frac12\\\\0&1&\\frac13\\end{bmatrix}",46.94176,14.54846,9.54846,[[8.44843,3.60004],[8.44843,3.60004]]],
  ["\\begin{bmatrix}\\frac{x^2}{2}&0\\\\0&1\\end{bmatrix}",36.39317,15.38869,10.38867,[[10.17732,3.60004],[8.39996,3.60004]]],
  ["\\begin{bmatrix}\\frac{a_i}{b_j}&1\\\\0&\\frac12\\end{bmatrix}",36.84721,15.43452,10.43452,[[8.39996,5.42062],[8.44843,3.60004]]],
  ["\\begin{bmatrix}\\frac{1}{2}&\\frac{x}{2}\\\\\\frac{1}{2}&\\frac{x}{2}\\end{bmatrix}",33.87645,14.54846,9.54846,[[8.44843,3.60004],[8.44843,3.60004]]],
  ["\\begin{Bmatrix}\\frac12&\\frac13\\\\\\frac14&\\frac15\\end{Bmatrix}",37.77228,14.54846,9.54846,[[8.44843,3.60004],[8.44843,3.60004]]],
  ["\\begin{Bmatrix}\\frac1x&0\\\\0&\\frac1y\\end{Bmatrix}",38.6415,15.1532,10.1532,[[8.44843,3.60004],[8.44843,4.80951]]],
  ["\\begin{Bmatrix}\\frac{a}{b}&1\\\\0&\\frac{c}{d}\\end{Bmatrix}",38.30054,14.5001,9.50012,[[8.39996,3.60004],[8.39996,3.60004]]],
  ["\\begin{Bmatrix}\\frac{1}{1+x^2}&x\\\\0&\\frac12\\end{Bmatrix}",52.34875,14.88933,9.88931,[[8.44843,4.28175],[8.44843,3.60004]]],
  ["\\begin{Bmatrix}\\frac{1}{1-x^2}&0\\\\0&\\frac{1}{1+x^2}\\end{Bmatrix}",67.03633,15.23018,10.23018,[[8.44843,4.28175],[8.44843,4.28175]]],
  ["\\begin{Bmatrix}\\frac{x}{y}&1\\\\\\frac{1}{y}&0\\end{Bmatrix}",36.93477,15.7337,10.7337,[[8.39996,4.80951],[8.44843,4.80951]]],
  ["\\begin{Bmatrix}\\frac{1}{i}&0\\\\0&\\frac{1}{j}\\end{Bmatrix}",37.77228,15.1532,10.1532,[[8.44843,3.60004],[8.44843,4.80951]]],
  ["\\begin{Bmatrix}\\frac{1}{2}&x\\\\1&\\frac{1}{2}\\end{Bmatrix}",37.77228,14.54846,9.54846,[[8.44843,3.60004],[8.44843,3.60004]]],
  ["\\begin{Bmatrix}\\frac{x+1}{2}&x\\\\1&\\frac{1}{x+1}\\end{Bmatrix}",59.11957,14.88933,9.88931,[[8.44843,3.60004],[8.44843,4.28175]]],
  ["\\begin{Bmatrix}\\frac{a}{b}\\\\\\frac{c}{d}\\end{Bmatrix}",21.73767,14.5001,9.50012,[[8.39996,3.60004],[8.39996,3.60004]]],
  ["\\begin{Bmatrix}\\frac{1}{2}\\\\1\\end{Bmatrix}",21.38615,14.52423,9.52423,[[8.44843,3.60004],[8.39996,3.60004]]],
  ["\\begin{Bmatrix}1&0&\\frac12\\\\0&1&\\frac13\\end{Bmatrix}",51.38618,14.54846,9.54846,[[8.44843,3.60004],[8.44843,3.60004]]],
  ["\\begin{Bmatrix}\\frac{x^2}{2}&0\\\\0&1\\end{Bmatrix}",40.8376,15.38869,10.38867,[[10.17732,3.60004],[8.39996,3.60004]]],
  ["\\begin{Bmatrix}\\frac{a_i}{b_j}&1\\\\0&\\frac12\\end{Bmatrix}",41.29164,15.43452,10.43452,[[8.39996,5.42062],[8.44843,3.60004]]],
  ["\\begin{Bmatrix}\\frac{1}{2}&\\frac{x}{2}\\\\\\frac{1}{2}&\\frac{x}{2}\\end{Bmatrix}",38.32088,14.54846,9.54846,[[8.44843,3.60004],[8.44843,3.60004]]],
  ["A=\\begin{pmatrix}\\frac12&\\frac13\\\\\\frac14&\\frac15\\end{pmatrix}",58.32777,14.54846,9.54846,[[8.44843,3.60004],[8.44843,3.60004]]],
  ["A=\\begin{pmatrix}\\frac{1}{1+x^2}&x\\\\0&\\frac12\\end{pmatrix}",72.90425,14.88933,9.88931,[[8.44843,4.28175],[8.44843,3.60004]]],
  ["A=\\begin{bmatrix}\\frac12&\\frac13\\\\\\frac14&\\frac15\\end{bmatrix}",54.16109,14.54846,9.54846,[[8.44843,3.60004],[8.44843,3.60004]]],
  ["A=\\begin{Bmatrix}\\frac12&\\frac13\\\\\\frac14&\\frac15\\end{Bmatrix}",58.60551,14.54846,9.54846,[[8.44843,3.60004],[8.44843,3.60004]]]
];
await test(async(page,k,f,q)=>{
  await measuredGrid(page,q,rows);
  // Read the actual strokes, independently of the mpadded boxes. All
  // four tables contain the same fractions. Recolour just the digits and
  // delimiters to separate them from the two rows of fraction rules.
  const samples=await q('#paper math').evaluateAll(async terms=>{
    const board=document.createElement('div');board.id='matrix-paint';
    board.style.cssText='position:absolute;left:0;top:0;width:720px;display:grid;grid-template-columns:repeat(2,360px);color:black;background:white;z-index:9999';
    for(const i of [0,15,30,45]){
      const m=terms[i].cloneNode(true);
      m.style.cssText='display:inline;display:inline math;padding:0;font-size:60px;overflow:visible;color:black';
      for(const frac of m.querySelectorAll('mfrac')){
        frac.firstElementChild.style.color='red';
        frac.lastElementChild.style.color='blue';
      }
      for(const sign of m.querySelectorAll('mo'))sign.style.color='green';
      const wrapper=document.createElement('div');wrapper.style.cssText='height:216px;display:flex;align-items:center;justify-content:center';
      wrapper.append(m);board.append(wrapper);
    }
    document.body.append(board);board.getBoundingClientRect();await document.fonts.ready;
    const rect=t=>t.getBoundingClientRect(),start=rect(board);
    return [...board.children].map(node=>{
      const box=rect(node),grid=rect(node.querySelector('mtable'));
      return {left:box.left-start.left,top:box.top-start.top,y:grid.top-box.top};
    });
  });
  const board=q('#matrix-paint'),png=await board.screenshot({scale:'css',animations:'disabled'});
  if(process.env.RILLMARK_INK_DIR)await writeFile(process.env.RILLMARK_INK_DIR+'/fraction-grid-'+process.env.RILLMARK_ENGINE+'.png',png);
  const paint=await board.evaluate(async(el,{samples,url})=>{
    el.remove();
    const img=new Image();img.src=url;await img.decode();
    const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
    const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
    return samples.map(({left,top,y})=>{
      const data=ctx.getImageData(left,top,360,216).data;
      const rows=Array.from({length:4},()=>({rule:[],upper:[],lower:[],length:0})),sign=[[],[]];
      for(let i=0;i<216;i++){
        let run=0;
        for(let j=0;j<360;j++){
          const o=4*(360*i+j),r=data[o],g=data[o+1],b=data[o+2];
          const split=r>b+96?80:b>r+96?135:108;
          const side=+(j>=180),entry=rows[2*+(i>=split)+side];
          if(r>b+96)entry.upper.push(i);
          if(b>r+96)entry.lower.push(i);
          if(g>r+64)sign[side].push(i);
          if(Math.max(r,g,b)<128){
            entry.length=Math.max(entry.length,++run);entry.rule.push(i);
          }else run=0;
        }
      }
      const range=a=>[a[0]??null,a.at(-1)??null];
      return {y,sign:sign.map(range),rows:rows.map(({rule,upper,lower,length})=>
        ({rule:range(rule),upper:range(upper),lower:range(lower),length}))};
    });
  },{samples,url:'data:image/png;base64,'+png.toString('base64')});
  let axis=0,width=0;
  for(const [i,{rows,sign,y}] of paint.entries()){
    const why=JSON.stringify(paint[i]);
    for(const [j,{rule,upper,lower,length}] of rows.entries()){
      const line=(rule[1]+1+rule[0])/2;
      const expected=5.94843+(j>=2?12.04847:0);
      axis=Math.max(axis,Math.abs((line-y)/6-expected));
      width=Math.max(width,Math.abs(length/6-3.98613));
      assert.ok(upper[1]-upper[0]>19&&lower[1]-lower[0]>19,why);
      assert.ok(rule[1]>rule[0]&&rule[0]>upper[1]+1&&lower[0]>rule[1]+1,why);
      assert.ok(axis<.32&&width<.21,why);
      if(j>=2)assert.ok(upper[0]>rows[j-2].lower[1]+1,why);
    }
    for(const [top,bottom] of sign){
      if(i)assert.ok(bottom-top>136&&bottom-top<148,why);
      else assert.equal(top,null);
    }
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log('Fraction rule paint errors in pt, axis / length',[axis,width]);
});
console.log('Fractions share a matrix baseline with letters and expand only the required side of their row');
