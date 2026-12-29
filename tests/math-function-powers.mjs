
import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';

// TeX Live 2026, article 10pt, amsmath. \textstyle width, height, depth
// in pt. The right edge of an upright name is the exponent's origin.
const rows=[
  ["\\sin^2 x",24.14583,8.7175,0],
  ["\\sin^2(x)",30.257,8.7175,2.5],
  ["\\sin^n x",25.10303,7.22028,0],
  ["\\cos^2 x",25.25693,8.14003,0],
  ["\\cos^2(x)",31.3681,8.14003,2.5],
  ["\\cos^n x",26.21413,6.6428,0],
  ["\\tan^2 x",26.31252,8.1897,0],
  ["\\tan^2(x)",32.42369,8.1897,2.5],
  ["\\tan^n x",27.26971,6.69247,0],
  ["\\cot^2 x",25.20139,8.1897,0],
  ["\\cot^2(x)",31.31256,8.1897,2.5],
  ["\\cot^n x",26.15858,6.69247,0],
  ["\\sec^2 x",24.70135,8.14003,0],
  ["\\sec^2(x)",30.81253,8.14003,2.5],
  ["\\sec^n x",25.65855,6.6428,0],
  ["\\csc^2 x",24.70135,8.14003,0],
  ["\\csc^2(x)",30.81253,8.14003,2.5],
  ["\\csc^n x",25.65855,6.6428,0],
  ["\\log^2 x",24.78471,8.98335,1.94444],
  ["\\log^2(x)",30.89589,8.98335,2.5],
  ["\\log^n x",25.74191,7.48613,1.94444],
  ["\\ln^2 x",20.20139,8.98335,0],
  ["\\ln^2(x)",26.31256,8.98335,2.5],
  ["\\ln^n x",21.15858,7.48613,0],
  ["\\sinh^2 x",29.7014,8.98335,0],
  ["\\sinh^2(x)",35.81258,8.98335,2.5],
  ["\\sinh^n x",30.6586,7.48613,0],
  ["\\cosh^2 x",30.8125,8.98335,0],
  ["\\cosh^2(x)",36.92368,8.98335,2.5],
  ["\\cosh^n x",31.7697,7.48613,0],
  ["\\tanh^2 x",31.86809,8.98335,0],
  ["\\tanh^2(x)",37.97926,8.98335,2.5],
  ["\\tanh^n x",32.82529,7.48613,0],
  ["\\exp^2 x",27.14584,8.14003,1.94444],
  ["\\exp^2(x)",33.25702,8.14003,2.5],
  ["\\exp^n x",28.10304,6.6428,1.94444],
  ["\\sin^2x+\\cos^2x",61.6249,8.7175,0.83333],
  ["\\sin^2x+\\cos^2x=1",79.95813,8.7175,0.83333],
  ["\\sin^2t",22.04167,8.7175,0],
  ["\\sin^2y",23.69215,8.7175,1.94444],
  ["\\sin^2 x_i",27.47511,8.7175,1.49998],
  ["\\sin^{n+1} x",35.22807,8.7175,0],
  ["\\sin^{-1} x",30.39584,8.7175,0],
  ["\\cos^{-1}x",31.50694,8.14003,0],
  ["\\tan^{-1} x",32.56253,8.1897,0],
  ["\\sin^2\\theta",23.40279,8.7175,0],
  ["\\cos^2\\theta",24.51389,8.14003,0],
  ["\\arcsin^2 x",37.50696,8.7175,0],
  ["\\arccos^2 x",38.61806,8.14003,0],
  ["\\arctan^2 x",39.67365,8.1897,0],
  ["\\coth^2 x",30.75696,8.98335,0],
  ["\\sin^2 (2x)",35.25702,8.7175,2.5],
  ["\\sin^2\\theta+\\cos^2\\theta=1",78.47205,8.7175,0.83333],
  ["\\sin^2 \\pi",24.48961,8.7175,0],
  ["\\cos^{2n} \\alpha",30.91902,8.14003,0],
  ["\\ln^{n-1} \\beta",31.86348,8.98335,1.94444],
  ["\\sin^{n+1} \\omega",36.09612,8.7175,0],
  ["\\sec^2 \\gamma",24.71893,8.14003,1.94444],
  ["\\cos^2 \\delta",24.36456,8.14003,0],
  ["\\sin^2 \\lambda",24.26392,8.7175,0]
];
const operators={
  sin:[12.2778,4.20639],
  cos:[13.3889,3.62892],
  tan:[14.44449,3.67859],
  cot:[13.33336,3.67859],
  sec:[12.83333,3.62892],
  csc:[12.83333,3.62892],
  log:[12.91669,4.47224],
  ln:[8.33336,4.47224],
  sinh:[17.83337,4.47224],
  cosh:[18.94447,4.47224],
  tanh:[20.00006,4.47224],
  exp:[15.27782,3.62892],
  arcsin:[25.63893,4.20639],
  arccos:[26.75003,3.62892],
  arctan:[27.80562,3.67859],
  coth:[18.88893,4.47224]
};
await test(async(page,k,f,q)=>{
  const peak=[0,0,0,0];
  await mixedMath(page,q,rows,(a,ref,why)=>{
    const composite=ref.tex.includes('+\\cos');
    const w=Math.abs(a.width-ref.width);
    const col=composite?1:0;
    peak[col]=Math.max(peak[col],w);
    assert.ok(w<(composite ? .12 : .08),why);
    if(process.env.RILLMARK_ENGINE!=='firefox'){
      assert.ok(Math.abs(a.above-ref.above)<.05&&Math.abs(a.below-ref.below)<.05,why);
    }
    assert.ok(Math.abs(a.before-a.line)<1&&Math.abs(a.after-a.line)<1,why);
  });
  const samples=await q('#paper math').evaluateAll(async items=>{
    const rect=e=>e.getBoundingClientRect();
    const marker=e=>e.appendChild(document.createElementNS(e.namespaceURI,'mspace'));
    const groups=[];
    for(const size of [16,24,32,48]){
      for(const term of items)term.style.fontSize=size+'px';
      rect(items[0]);await document.fonts.ready;
      groups.push(items.map(term=>[...term.querySelectorAll('.rm-function-power > msup')].map(s=>{
        const [base,label]=s.children;
        const a=marker(base),b=marker(label),origin=marker(term);
        const rise=10*(rect(a).top-rect(b).top)/size;
        const advance=10*(rect(label).left-rect(base).left)/size;
        const shift=10*(rect(a).top-rect(origin).top)/size;
        a.remove();b.remove();origin.remove();
        return {name:base.textContent,label:label.textContent,size,rise,advance,shift};
      })));
    }
    return groups;
  });
  for(const terms of samples){
    assert.equal(terms.length,rows.length);
    for(const [i,items] of terms.entries()){
      const tex=rows[i][0],why=JSON.stringify({tex,items});
      const ops=[...tex.matchAll(/\\([a-z]+)\^(?:\{([^}]+)\}|([a-z0-9]))/g)];
      assert.ok(ops.length>0,why);
      assert.deepEqual(items.map(o=>[o.name,o.label]),
        ops.map(m=>[m[1],(m[2]||m[3]).replaceAll('-','−')]),why);
      for(const o of items){
        const [width,rise]=operators[o.name];
        peak[2]=Math.max(peak[2],Math.abs(o.advance-width));
        peak[3]=Math.max(peak[3],Math.abs(o.rise-rise));
        assert.ok(Math.abs(o.shift)<.015,why);
        assert.ok(peak[2]<.025&&peak[3]<.025,why);
      }
    }
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log('Function powers in pt, single / identity / advance / rise',peak);
});
console.log('Operator names set distinct exponent heights without shifting the argument or baseline');
