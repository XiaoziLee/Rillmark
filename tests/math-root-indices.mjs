import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import {scriptedRadical} from './helpers/scripted-radical.mjs';

// TeX Live 2026, 10pt article, amsmath. Text-style width, height,
// depth (pt). Include isolated letters, digits, sums with and without
// descenders, and one term retaining a simultaneous superscript.
const rows=[
  ["\\sqrt{x_i}",17.37791,7.25273,3.14723],
  ["\\sqrt{x_j}",18.26219,6.57217,3.82779],
  ["\\sqrt{x_n}",19.49196,7.25273,3.14723],
  ["\\sqrt{y_i}",16.56546,7.0305,3.36946],
  ["\\sqrt{a_{ij}}",20.6621,6.57217,3.82779],
  ["\\sqrt{x_{i+1}}",27.50296,6.83606,3.5639],
  ["\\sqrt{x_{i-1}}",27.61406,6.83606,3.5639],
  ["\\sqrt{x_{i+j}}",27.2304,6.57217,3.82779],
  ["\\sqrt{y_{i+2}}",26.6905,6.83606,3.5639],
  ["\\sqrt{x_{i-j}}",27.34149,6.57217,3.82779],
  ["\\sqrt{x_{ij}}",21.09148,6.57217,3.82779],
  ["\\sqrt{y_{12}}",21.70844,7.0305,3.36946],
  ["\\sqrt{a_{12}}",22.0915,7.25273,3.14723],
  ["\\sqrt{p_{ik}}",21.11406,7.0305,3.36946],
  ["\\sqrt{a_{n+1}}",29.18762,6.83606,3.5639],
  ["\\sqrt{x_{2n-1}}",33.71423,6.83606,3.5639],
  ["\\sqrt{y_{23}}",21.70844,7.0305,3.36946],
  ["\\sqrt{T_{n-1}}",31.52324,9.1,3.30008],
  ["\\sqrt{t_n}",17.3878,8.17535,2.22461],
  ["\\sqrt{f_i}",16.5585,8.34995,2.05002],
  ["\\sqrt{i_n}",17.22182,8.39758,2.00238],
  ["\\sqrt{j_n}",17.89474,8.17535,2.22461],
  ["\\sqrt{T_i}",17.5064,8.51662,1.88335],
  ["\\sqrt{b_j}",18.50523,8.8917,3.50839],
  ["\\sqrt{b_{ij}}",21.33452,8.8917,3.50839],
  ["\\sqrt{i_j}",17.6587,8.71709,3.683],
  ["\\sqrt{i_{n+1}}",27.34686,7.98091,2.41905],
  ["\\sqrt{b_{n+1}}",29.86005,9.15556,3.24452],
  ["\\sqrt{a_{100}}",26.07764,7.25273,3.14723],
  ["\\sqrt{j_{2n}}",21.88087,8.17535,2.22461],
  ["\\sqrt{x_i+x_j}",39.52888,7.33607,3.06389],
  ["\\sqrt{x_i-x_j}",39.52888,7.33607,3.06389],
  ["\\sqrt{1+x_i}",34.60007,8.32217,2.07779],
  ["\\sqrt{x_i+1}",34.60007,8.32217,2.07779],
  ["\\sqrt{1-x_i}",34.60007,8.32217,2.07779],
  ["\\sqrt{x_n+x_n}",42.8727,8.01662,2.38335],
  ["\\sqrt{x_n-y_n}",42.06024,7.79439,2.60558],
  ["\\sqrt{x_{i+1}-x_i}",48.76965,7.59995,2.80002],
  ["\\sqrt{x_i+y_j}",38.71643,7.33607,3.06389],
  ["\\sqrt{a_{ij}+b_{ij}}",45.88539,8.8917,3.50839],
  ["\\sqrt{x_{i+1}+x_{i-1}}",59.0058,7.59995,2.80002],
  ["\\sqrt{T_i+t_i}",36.66893,8.51662,1.88335],
  ["\\sqrt{1+x_{ij}}",39.98029,8.6417,3.75839],
  ["\\sqrt{x_{2k}+y_j}",44.29344,7.33607,3.06389],
  ["\\sqrt{x_i^2+x_i}",41.46811,9.43407,2.96602],
  ["\\sqrt{x_j^2+y_j}",41.53993,11.75356,6.64659]
];

await test(async(page,k,f,q)=>{
  let width=0,drop=0;
  await mixedMath(page,q,rows,(a,ref,why)=>{
    width=Math.max(width,Math.abs(a.width-ref.width));
    assert.ok(width<.075,why);
    if(process.env.RILLMARK_ENGINE!=='firefox'){
      assert.ok(Math.abs(a.above-ref.above)<.05&&Math.abs(a.below-ref.below)<.05,why);
    }
    const before=Math.max(0,ref.above-11.8)*a.unit;
    const after=Math.max(0,ref.below-4.7)*a.unit;
    assert.ok(Math.abs(a.before-a.line-before)<1&&Math.abs(a.after-a.line-after)<1,why);
  });
  const measured=await q('#paper math').evaluateAll(async terms=>{
    const rect=t=>t.getBoundingClientRect();
    const mark=t=>t.appendChild(document.createElementNS(t.namespaceURI,'mspace'));
    const groups=[];
    for(const px of [16,24,32,48]){
      for(const term of terms)term.style.fontSize=px+'px';
      rect(terms[0]);await document.fonts.ready;
      groups.push(terms.map(root=>[...root.querySelectorAll('.rm-scripted-root msub')].map(s=>{
        const [base,label]=s.children;
        const a=mark(base),b=mark(label),origin=mark(root);
        const fall=10*(rect(b).top-rect(a).top)/px;
        const baseline=10*(rect(a).top-rect(origin).top)/px;
        a.remove();b.remove();origin.remove();
        return {name:base.textContent+'_'+label.textContent,px,fall,baseline};
      })));
    }
    return groups;
  });
  for(const group of measured){
    assert.equal(group.length,rows.length);
    for(const [i,entries] of group.entries()){
      const tex=rows[i][0],why=JSON.stringify({tex,entries});
      const ref=[...tex.matchAll(/[A-Za-z]_(?:\{[^}]+\}|[A-Za-z0-9])(?!\^)/g)]
        .map(m=>m[0].replaceAll(/[{}]/g,'').replaceAll('-','−'));
      assert.ok(ref.length>0,why);
      assert.deepEqual(entries.map(s=>s.name),ref,why);
      for(const item of entries){
        assert.ok(Math.abs(item.baseline)<.015,why);
        drop=Math.max(drop,Math.abs(item.fall-1.49998));
        assert.ok(drop<.035,why);
      }
    }
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log('Indexed root errors in pt, width / drop',[width,drop]);
  await scriptedRadical(q,rows,'root-indices');
},{width:1400,height:900});
console.log('Indexed variables retain their descenders without stretching or clipping the radical');
