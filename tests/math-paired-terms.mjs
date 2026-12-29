import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {scriptPairs} from './helpers/script-pairs.mjs';
import {fenceInk} from './helpers/fence-ink.mjs';

// TeX Live 2026, 10pt article, amsmath. Full width / height / depth,
// then the original height before the optional outer square (pt).
const rows=[
  ["\\left(x_i^2\\right)",19.36812,8.50005,3.50006,null],
  ["\\left(x_j^2\\right)^2",23.85425,10.53896,3.96402,8.50005],
  ["\\left(a_i^k\\right)",19.37277,8.50005,3.50006,null],
  ["\\left(f_i^2\\right)^2",24.11124,10.53896,3.50006,8.50005],
  ["\\left(a_j^j\\right)",21.44391,11.50008,6.50009,null],
  ["\\left(x_1^2\\right)^2",23.85425,10.53896,3.50006,8.50005],
  ["\\left(y_0^n\\right)",18.48273,7.5,2.5,null],
  ["\\left(a_{ij}^k\\right)^2",25.98158,10.53896,3.96402,8.50005],
  ["\\left(x_{i+1}^2\\right)",28.33632,8.50005,3.50006,null],
  ["\\left(x_i^{n+1}\\right)^2",34.9365,10.82779,3.50006,8.78888],
  ["\\left(x_i^2+y_i^2\\right)",41.33798,8.50005,3.50006,null],
  ["\\left(x_i^2-y_j^2\\right)^2",45.82411,10.53896,3.96402,8.50005],
  ["\\left(a_i^i\\right)",17.78189,8.50005,3.50006,null],
  ["\\left(x_k^n\\right)^2",23.42253,9.53891,2.83209,7.5],
  ["\\left(x_0^0\\right)",19.36812,8.50005,3.50006,null],
  ["\\left(y_j^n\\right)^2",24.35777,10.53896,3.96402,8.50005],
  ["\\left(x_n^n\\right)",18.9364,7.5,2.5,null],
  ["\\left(T_i^2\\right)^2",25.37163,10.53896,3.50006,8.50005],
  ["\\left(x_i^j\\right)",21.87329,11.50008,6.50009,null],
  ["\\left(x_j^j\\right)^2",26.35942,13.53899,6.50009,11.50008],
  ["\\left(T_j^j\\right)",23.39067,11.50008,6.50009,null],
  ["\\left(f_j^k\\right)^2",24.54527,10.53896,3.96402,8.50005],
  ["\\left(a_{ij}^{n+1}\\right)",30.02098,8.78888,4.14851,null],
  ["\\left(a_n^{2n-1}\\right)^2",38.60434,10.53896,3.50006,8.50005],
  ["\\left(x_{n-1}^{n+1}\\right)",30.56146,8.78888,3.50006,null],
  ["\\left(f_{n+1}^{2n}\\right)^2",34.11708,10.53896,3.50006,8.50005],
  ["\\left(x_{12}^{23}\\right)",23.35425,8.50005,3.50006,null],
  ["\\left(x_{ij}^{2k}\\right)^2",28.27441,10.53896,3.96402,8.50005],
  ["\\left(x_{in}^{mn}\\right)",26.03252,7.5,2.60292,null],
  ["\\left(A_{ij}^{k+1}\\right)^2",36.19807,11.17778,4.14851,9.13887],
  ["\\left(x_i^2+x_j^2\\right)",41.79166,8.50005,3.96402,null],
  ["\\left(x_{i+1}^2-x_i^2\\right)^2",55.24599,10.53896,3.50006,8.50005],
  ["\\left(x_{ij}^2+y_{ij}^2\\right)",46.09264,8.50005,3.96402,null],
  ["\\left(x_{i+1}^{n+1}+y_{j-1}^{n-1}\\right)^2",68.0997,10.82779,4.14851,8.78888],
  ["\\left\\lVert x_i^2+y_i^2\\right\\rVert^2",47.76854,10.53897,3.50006,8.50006],
  ["\\left\\lVert x_j^j\\right\\rVert",21.03998,11.50009,6.50009,null],
  ["\\left[x_j^2\\right]",18.53477,8.50005,3.96402,null],
  ["\\left[x_i^2,y_j^2\\right)",33.14359,8.50005,3.96402,null],
  ["\\left|x_i^2-y_j^2\\right|^2",43.32405,10.53897,3.96402,8.50006],
  ["\\left\\langle x_j^j\\right\\rangle^2",26.63719,13.53899,6.50009,11.50008]
];

await test(async(page,k,f,q)=>{
  await scriptPairs(page,q,rows);
  const ink=await fenceInk(q,'paired-terms',60,510,96);
  assert.equal(ink.length,rows.length);
  const peak=[0,0];
  function check(i,actual,expected,max,why){
    const err=Math.abs(actual-expected);
    peak[i]=Math.max(peak[i],err);
    assert.ok(err<max,why);
  }
  for(const [i,v] of ink.entries()){
    const [tex,width,,depth,baseHeight]=rows[i];
    // In these fixtures a natural sign may have 2.5pt depth, a 12pt
    // sign allows a .65pt overhang, and the next size is 18pt.
    const target=depth<3?2.5:depth<5?3.50006:6.50009;
    const why=JSON.stringify({tex,depth,v});
    assert.equal(v.bars.length,tex.includes('\\lVert')?4:2,why);
    assert.equal(v.power!==null,baseHeight!==null,why);
    if(v.power)assert.ok(v.power[0]>v.bars.at(-1)[1],why);
    for(const [left,right,h,d] of v.bars){
      assert.ok(left>0&&right<width,why);
      check(0,h,5+target,.2,why);
      check(0,d,target,.2,why);
    }
  }
  const heights=await q('#paper math').evaluateAll(async terms=>{
    const mark=t=>t.appendChild(document.createElementNS(t.namespaceURI,'mspace'));
    const values=[];
    for(const px of [16,24,32,48]){
      for(const t of terms)t.style.fontSize=px+'px';
      terms[0].getBoundingClientRect();await document.fonts.ready;
      values.push(terms.map(t=>{
        const power=t.querySelector('.rm-fence-power > msup');
        if(!power)return null;
        const [a,b]=[...power.children].map(mark);
        const rise=10*(a.getBoundingClientRect().top-b.getBoundingClientRect().top)/px;
        a.remove();b.remove();
        return rise;
      }));
    }
    return values;
  });
  for(const values of heights){
    assert.equal(values.length,rows.length);
    for(const [i,v] of values.entries()){
      const [tex,,,,h]=rows[i];
      if(h===null)assert.equal(v,null,tex);
      else check(1,v,h-162018/65536,.03,JSON.stringify({tex,v,h}));
    }
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log('Peak sign and outer rise errors in pt',peak);
},{width:1600,height:900});
console.log('Side scripts retain TeX clearance inside fences, and outer squares start above the highest endpoint');
