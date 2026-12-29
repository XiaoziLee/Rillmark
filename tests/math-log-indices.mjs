import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';

// TeX Live 2026, amsmath, article 10pt. The last two columns isolate
// the lower and upper baselines using TeX's \tracingoutput=1: read
// the shift of the script box, then the first child's height inside
// the vertical stack when both scripts are present.
const metrics=[
  ["\\log_2 x",24.78471,6.94444,2.44443,2.44443,0],
  ["\\log_2^2 x",24.78471,8.98335,2.47217,2.47217,4.47224],
  ["\\log_2^{n+1} x",35.86696,8.98335,2.47217,2.47217,4.47224],
  ["\\log_{10} x",28.77084,6.94444,2.44443,2.44443,0],
  ["\\log_{10}^2 x",28.77084,8.98335,2.47217,2.47217,4.47224],
  ["\\log_{10}^{n+1} x",35.86696,8.98335,2.47217,2.47217,4.47224],
  ["\\log_a x",25.13623,6.94444,2.44443,2.44443,0],
  ["\\log_a^2 x",25.13623,8.98335,2.47217,2.47217,4.47224],
  ["\\log_a^{n+1} x",35.86696,8.98335,2.47217,2.47217,4.47224],
  ["\\log_b x",24.31525,6.94444,2.44443,2.44443,0],
  ["\\log_b^2 x",24.78471,8.98335,2.47217,2.47217,4.47224],
  ["\\log_b^{n+1} x",35.86696,8.98335,2.82211,2.82211,4.47225],
  ["\\log_n x",25.74191,6.94444,2.44443,2.44443,0],
  ["\\log_n^2 x",25.74191,8.98335,2.47217,2.47217,4.47224],
  ["\\log_n^{n+1} x",35.86696,8.98335,2.47217,2.47217,4.47224],
  ["\\log_i x",23.62787,6.94444,2.44443,2.44443,0],
  ["\\log_i^2 x",24.78471,8.98335,2.47217,2.47217,4.47224],
  ["\\log_i^{n+1} x",35.86696,8.98335,2.59294,2.59294,4.47225],
  ["\\log_j x",24.51215,6.94444,3.80553,2.44443,0],
  ["\\log_j^2 x",24.78471,8.98335,3.83327,2.47217,4.47224],
  ["\\log_j^{n+1} x",35.86696,8.98335,3.95404,2.59294,4.47225],
  ["\\log_{i+1} x",33.75291,6.94444,3.27777,2.44443,0],
  ["\\log_{i+1}^2 x",33.75291,8.98335,3.30551,2.47217,4.47224],
  ["\\log_{i+1}^{n+1} x",35.86696,8.98335,3.42628,2.59294,4.47225],
  ["\\log_{n-1} x",35.97806,6.94444,3.27777,2.44443,0],
  ["\\log_{n-1}^2 x",35.97806,8.98335,3.30551,2.47217,4.47224],
  ["\\log_{n-1}^{n+1} x",35.97806,8.98335,3.30551,2.47217,4.47224],
  ["\\log_{2n} x",29.72804,6.94444,2.44443,2.44443,0],
  ["\\log_{2n}^2 x",29.72804,8.98335,2.47217,2.47217,4.47224],
  ["\\log_{2n}^{n+1} x",35.86696,8.98335,2.47217,2.47217,4.47224],
  ["\\log_a^2 b",23.71262,8.98335,2.47217,2.47217,4.47224],
  ["\\log_2 y",24.33104,6.94444,2.44443,2.44443,0],
  ["\\log_{10}(x)",34.88202,7.5,2.5,2.44443,0],
  ["\\log_2^2(x)",30.89589,8.98335,2.5,2.47217,4.47224],
  ["\\log^2_2 x",24.78471,8.98335,2.47217,2.47217,4.47224],
  ["\\log_2^j x",24.78471,9.43745,2.6666,2.6666,4.80552],
  ["\\log_i^j x",24.51215,9.43745,2.78741,2.78741,4.80553],
  ["\\log_{n+1}^j x",35.86696,9.43745,3.49994,2.6666,4.80552],
  ["\\log_{10}^{-1} x",31.03473,8.98335,2.47217,2.47217,4.47224],
  ["\\log_j^n x",25.74191,7.48613,3.83327,2.47217,4.47224],
  ["\\log_{10}\\theta",28.0278,6.94444,2.44443,2.44443,0],
  ["\\log_{10}^{n-1} \\alpha",36.69682,8.98335,2.47217,2.47217,4.47224]
];
await test(async(page,k,f,q)=>{
  const errors=[0,0,0,0];
  await mixedMath(page,q,metrics,(a,ref,why)=>{
    errors[0]=Math.max(errors[0],Math.abs(a.width-ref.width));
    assert.ok(errors[0]<.06,why);
    if(process.env.RILLMARK_ENGINE!=='firefox'){
      assert.ok(Math.abs(a.above-ref.above)<.05&&Math.abs(a.below-ref.below)<.05,why);
    }
    assert.ok(Math.abs(a.before-a.line)<1&&Math.abs(a.after-a.line)<1,why);
  });
  const groups=await q('#paper math').evaluateAll(async terms=>{
    const rect=e=>e.getBoundingClientRect();
    const marker=e=>e.appendChild(document.createElementNS(e.namespaceURI,'mspace'));
    const results=[];
    for(const px of [16,24,32,48]){
      for(const m of terms)m.style.fontSize=px+'px';
      rect(terms[0]);await document.fonts.ready;
      results.push(terms.map(m=>{
        const [base,lower,upper]=m.querySelector('.rm-log-index').firstElementChild.children;
        const a=marker(base),b=marker(lower),c=upper&&marker(upper),origin=marker(m);
        const descent=10*(rect(b).top-rect(a).top)/px;
        const lift=c?10*(rect(a).top-rect(c).top)/px:0;
        const shift=10*(rect(a).top-rect(origin).top)/px;
        const offsets=[lower,upper].filter(Boolean).map(t=>10*(rect(t).left-rect(base).left)/px);
        a.remove();b.remove();c?.remove();origin.remove();
        return {base:base.textContent,px,descent,lift,shift,offsets,index:lower.textContent,power:upper?.textContent||''};
      }));
    }
    return results;
  });
  for(const group of groups){
    assert.equal(group.length,metrics.length);
    for(const [i,m] of group.entries()){
      const [tex,,,,drop,rise]=metrics[i];
      const why=JSON.stringify({tex,m,drop,rise});
      assert.equal(m.base,'log',why);
      const label=re=>(tex.match(re)?.[1]||'').replaceAll(/[{}]/g,'').replaceAll('-','−');
      assert.equal(m.index,label(/_(\{[^}]+\}|[a-z0-9])/),why);
      assert.equal(m.power,label(/\^(\{[^}]+\}|[a-z0-9])/),why);
      assert.equal(m.offsets.length,tex.includes('^')?2:1,why);
      assert.ok(Math.abs(m.shift)<.015,why);
      for(const x of m.offsets)errors[1]=Math.max(errors[1],Math.abs(x-12.91669));
      errors[2]=Math.max(errors[2],Math.abs(m.descent-drop));
      errors[3]=Math.max(errors[3],Math.abs(m.lift-rise));
      assert.ok(errors.slice(1).every(e=>e<.025),why);
    }
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log('Logarithms in pt, width / advance / drop / rise',errors);
});
console.log('Logarithm indices use the g descender and share a common origin with their optional exponent');
