import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';

// Textstyle hboxes in TeX Live 2026, article 10pt with amsmath. A
// preceding coefficient contributes a thin space of 3mu. Repeating
// the large operator must not add that space a second time.
const rows=[
  ["2\\sum_{i=1}^n",30.67656,8.04175,3.00005],
  ["2\\sum_{i=1}^n x",38.05846,8.04175,3.00005],
  ["a\\sum_{i=1}^n x",38.34433,8.04175,3.00005],
  ["2\\sum_{i=1}^n(x)",44.16963,8.04175,3.00005],
  ["1\\sum_{i=1}^n+1",45.121,8.04175,3.00005],
  ["2\\prod_{k=1}^n",31.15633,8.04175,3.00005],
  ["2\\prod_{k=1}^n x",38.53822,8.04175,3.00005],
  ["a\\prod_{k=1}^n x",38.8241,8.04175,3.00005],
  ["2\\prod_{k=1}^n(x)",44.6494,8.04175,3.00005],
  ["1\\prod_{k=1}^n+1",45.60077,8.04175,3.00005],
  ["2\\int_0^1",17.81944,10.09451,3.5556],
  ["2\\int_0^1 x",25.20134,10.09451,3.5556],
  ["a\\int_0^1 x",25.48721,10.09451,3.5556],
  ["2\\int_0^1(x)",31.31252,10.09451,3.5556],
  ["1\\int_0^1+1",32.26389,10.09451,3.5556],
  ["x_i\\sum_{k=1}^m x_k",48.61404,8.04175,3.00005],
  ["\\frac12\\sum_{k=1}^m x_k",45.95561,8.44843,3.44841],
  ["2\\sum_{i=1}^n x_i",41.38774,8.04175,3.00005],
  ["1+2\\prod_{k=1}^n k^2",60.05208,8.14003,3.00005],
  ["(x)\\sum_{i=1}^n x",46.55151,8.04175,3.00005],
  ["(x)\\prod_{k=1}^n x",47.03128,8.04175,3.00005],
  ["2\\sum_{i=1}^n\\sum_{k=1}^m x",65.32588,8.04175,3.00005],
  ["2\\sum_{i=1}^n\\prod_{k=1}^m x",64.21477,8.04175,3.00005],
  ["2\\int_0^1\\int_0^1 x",38.02077,10.09451,3.5556],
  ["2\\!\\sum_{i=1}^n",29.00993,8.04175,3.00005],
  ["2\\,\\sum_{i=1}^n",32.34319,8.04175,3.00005],
  ["2\\!\\int_0^1 x",23.53471,10.09451,3.5556],
  ["2\\,\\int_0^1 x",26.86797,10.09451,3.5556],
  ["2\\int_a^b f(x)\\,dx",51.0687,10.4445,3.5556],
  ["a\\sum_{k=0}^N",32.55331,9.8112,3.00005],
  ["a\\int_{-\\infty}^{+\\infty} x^2\\,dx",52.68513,9.91675,4.38895],
  ["\\frac12\\int_a^b f(x)\\,dx",52.4548,10.4445,3.5556],
  ["\\frac{1}{2}\\prod_{k=1}^n x_k",44.8445,8.44843,3.44841],
  ["x^2\\int_a^b x^2\\,dx",47.00615,10.4445,3.5556],
  ["x_i\\int_0^1 x^2\\,dx",46.31877,10.09451,3.5556],
  ["2\\sum_{i=1}^n\\left(\\frac{x}{y}\\right)",51.22237,11.50008,6.50009],
  ["2\\prod_{k=1}^n(1+x_k)",66.79172,8.04175,3.00005],
  ["a\\int_0^1(x+1)\\,dx",61.4073,10.09451,3.5556]
];

await test(async(p,k,f,q)=>{
  const widths=[];
  await mixedMath(p,q,rows,(a,ref,why)=>{
    widths.push(Math.abs(a.width-ref.width));
    assert.ok(widths.at(-1)<.07,why);
    if(process.env.RILLMARK_ENGINE!=='firefox'){
      assert.ok(Math.abs(a.above-ref.above)<.06,why);
      assert.ok(Math.abs(a.below-ref.below)<.06,why);
    }
    const extension=Math.max(0,ref.below-4.7)*a.unit;
    assert.ok(Math.abs(a.before-a.line)<1,why);
    assert.ok(Math.abs(a.after-a.line-extension)<1,why);
  });
  const gaps=await q('#paper math').evaluateAll(async terms=>{
    const pos=n=>n.getBoundingClientRect().left;
    const result=[];
    for(const size of [16,24,32,48]){
      for(const term of terms)term.style.fontSize=size+'px';
      pos(terms[0]);await document.fonts.ready;
      result.push(terms.map(term=>[...term.querySelectorAll('.rm-inline-series,.rm-inline-integral')].map(n=>{
        const [sign,low,high]=n.firstElementChild.children;
        return [sign.textContent,...[pos(sign)-pos(n),pos(low)-pos(sign),pos(high)-pos(sign)].map(x=>10*x/size)];
      })));
    }
    return result;
  });
  const delta=[];
  for(const group of gaps){
    assert.equal(group.length,rows.length);
    for(const [i,operators] of group.entries()){
      const [tex]=rows[i];
      assert.equal(operators.length,tex.match(/\\(?:sum|prod|int)/g).length,tex);
      for(const [j,[sign,left,lower,upper]] of operators.entries()){
        const expected={'∑':[10.55559,10.55559],'∏':[9.44447,9.44447],'∫':[4.72223,6.66667]}[sign];
        const why=JSON.stringify({tex,sign,left,lower,upper});
        delta.push(Math.abs(left-(j===0?10/6:0)));
        assert.ok(delta.at(-1)<.025,why);
        assert.ok(Math.abs(lower-expected[0])<.035&&Math.abs(upper-expected[1])<.035,why);
      }
    }
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log('Coefficient width and left gap errors (pt)',Math.max(...widths),Math.max(...delta));
});
console.log('Coefficients add one thin space before sums, products and integrals without doubling consecutive gaps');
