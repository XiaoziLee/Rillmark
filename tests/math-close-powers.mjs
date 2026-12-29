import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';

// TeX Live 2026, article 10pt, amsmath. In the \tracingoutput=1
// trace of every \textstyle sample the last exponent is a script box
// shifted by -3.62892pt, including when a sin has its own power.
const rows=[
  ["f(x)^2",23.95146,8.14003,2.5],
  ["f(x)^n",24.90866,7.5,2.5],
  ["f(x)^{n+1}",35.0337,8.14003,2.5],
  ["f(t)^2",21.8473,8.14003,2.5],
  ["f(t)^n",22.8045,7.5,2.5],
  ["f(t)^{n+1}",32.92955,8.14003,2.5],
  ["g(t)^2",21.00351,8.14003,2.5],
  ["g(t)^n",21.96071,7.5,2.5],
  ["g(t)^{n+1}",32.08575,8.14003,2.5],
  ["F(x)^2",25.79866,8.14003,2.5],
  ["F(x)^n",26.75586,7.5,2.5],
  ["F(x)^{n+1}",36.8809,8.14003,2.5],
  ["f(x+1)^2",41.17361,8.14003,2.5],
  ["f(x+1)^n",42.13081,7.5,2.5],
  ["f(x+1)^{n+1}",52.25586,8.14003,2.5],
  ["f(2x)^2",28.95148,8.14003,2.5],
  ["f(2x)^n",29.90868,7.5,2.5],
  ["f(2x)^{n+1}",40.03372,8.14003,2.5],
  ["f(y)^2",23.49779,8.14003,2.5],
  ["f(y)^n",24.45499,7.5,2.5],
  ["f(y)^{n+1}",34.58003,8.14003,2.5],
  ["\\sin(x)^2",30.257,8.14003,2.5],
  ["\\sin(x)^n",31.2142,7.5,2.5],
  ["\\sin(x)^{n+1}",41.33925,8.14003,2.5],
  ["\\cos(x)^2",31.3681,8.14003,2.5],
  ["\\cos(x)^n",32.3253,7.5,2.5],
  ["\\cos(x)^{n+1}",42.45035,8.14003,2.5],
  ["\\tan(x)^2",32.42369,8.14003,2.5],
  ["\\tan(x)^n",33.38089,7.5,2.5],
  ["\\tan(x)^{n+1}",43.50594,8.14003,2.5],
  ["\\log(x)^2",30.89589,8.14003,2.5],
  ["\\log(x)^n",31.85309,7.5,2.5],
  ["\\log(x)^{n+1}",41.97813,8.14003,2.5],
  ["\\exp(x)^2",33.25702,8.14003,2.5],
  ["\\exp(x)^n",34.21422,7.5,2.5],
  ["\\exp(x)^{n+1}",44.33926,8.14003,2.5],
  ["(x)^2",17.9792,8.14003,2.5],
  ["(2x)^n",23.93642,7.5,2.5],
  ["(x+1)^2",35.20135,8.14003,2.5],
  ["(x-1)^{n+1}",46.2836,8.14003,2.5],
  ["(1+x)^{-1}",41.45137,8.14003,2.5],
  ["(2x-1)^2",40.20137,8.14003,2.5],
  ["(1+x)^k",35.63539,8.49002,2.5],
  ["(a+b)^n",35.02081,7.5,2.5],
  ["(x+y)^2",35.46294,8.14003,2.5],
  ["(x_i)^2",21.30849,8.14003,2.5],
  ["(x^2)^2",22.46533,8.14003,2.5],
  ["(1-x^2)^{-1}",45.9375,8.14003,2.5],
  ["\\sin(2x)^2",35.25702,8.14003,2.5],
  ["\\sin(\\theta)^2",29.51396,8.14003,2.5],
  ["\\cos(\\theta)^2",30.62506,8.14003,2.5],
  ["\\log_{10}(x)^2",39.36815,8.14003,2.5],
  ["\\sin^2(x)^2",34.74313,8.7175,2.5]
];

await test(async(page,k,f,q)=>{
  const peak=[0,0,0];
  await mixedMath(page,q,rows,(a,ref,why)=>{
    peak[0]=Math.max(peak[0],Math.abs(a.width-ref.width));
    assert.ok(peak[0]<.08,why);
    if(process.env.RILLMARK_ENGINE!=='firefox'){
      assert.ok(Math.abs(a.above-ref.above)<.05&&Math.abs(a.below-ref.below)<.05,why);
    }
    assert.ok(Math.abs(a.before-a.line)<1&&Math.abs(a.after-a.line)<1,why);
  });
  const sets=await q('#paper math').evaluateAll(async items=>{
    const rect=e=>e.getBoundingClientRect();
    const marker=e=>e.appendChild(document.createElementNS(e.namespaceURI,'mspace'));
    const groups=[];
    for(const size of [16,24,32,48]){
      for(const term of items)term.style.fontSize=size+'px';
      rect(items[0]);await document.fonts.ready;
      groups.push(items.map(term=>[...term.querySelectorAll('.rm-close-power > msup')].map(s=>{
        const [base,label]=s.children;
        const a=marker(base),b=marker(label),origin=marker(term);
        const rise=10*(rect(a).top-rect(b).top)/size;
        const advance=10*(rect(label).left-rect(base).left)/size;
        const shift=10*(rect(a).top-rect(origin).top)/size;
        a.remove();b.remove();origin.remove();
        let namedRise=null;
        const named=term.querySelector('.rm-function-power > msup');
        if(named){
          const first=marker(named.firstElementChild),second=marker(named.lastElementChild);
          namedRise=10*(rect(first).top-rect(second).top)/size;
          first.remove();second.remove();
        }
        return {base:base.textContent,label:label.textContent,size,rise,advance,shift,namedRise};
      })));
    }
    return groups;
  });
  for(const group of sets){
    assert.equal(group.length,rows.length);
    for(const [i,terms] of group.entries()){
      const tex=rows[i][0],why=JSON.stringify({tex,terms});
      assert.equal(terms.length,1,why);
      const t=terms[0];
      assert.equal(t.base,')',why);
      assert.equal(t.label,tex.split(')^').at(-1).replaceAll(/[{}]/g,'').replaceAll('-','−'),why);
      assert.ok(Math.abs(t.shift)<.015,why);
      if(tex.startsWith('\\sin^2')){
        assert.ok(Math.abs(t.namedRise-4.20639)<.025,why);
        assert.ok(Math.abs(t.namedRise-t.rise-.57747)<.035,why);
      }
      peak[1]=Math.max(peak[1],Math.abs(t.advance-3.8889));
      peak[2]=Math.max(peak[2],Math.abs(t.rise-3.62892));
      assert.ok(peak[1]<.025&&peak[2]<.025,why);
    }
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log('Closing powers in pt, overall / advance / rise',peak);
});
console.log('A script on a closing parenthesis retains its text-style shift in ordinary and named applications');
