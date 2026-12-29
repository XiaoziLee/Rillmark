import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';

// TeX Live 2026, article 10pt with amsmath. Text-style box width,
// height, depth and the isolated 5pt superscript advances.
const rows=[
  ["\\frac{x^{n+1}}{2}",20.38052,10.28847,3.44841],
  ["\\frac{1}{x^{n+1}}",20.38052,8.44843,3.44841],
  ["\\frac{x^{12}}{2}",14.24039,10.17732,3.44841],
  ["\\frac{1}{x^{12}}",14.24039,8.44843,3.44841],
  ["\\frac{x^{ij}}{2}",13.33842,10.28745,3.44841],
  ["\\frac{1}{x^{ij}}",13.33842,8.44843,3.44841],
  ["\\frac{x^{n-1}}{2}",20.65828,10.28847,3.44841],
  ["\\frac{1}{x^{n-1}}",20.65828,8.44843,3.44841],
  ["\\frac{x^{i+j}}{2}",18.4774,10.28847,3.44841],
  ["\\frac{1}{x^{i+j}}",18.4774,8.44843,3.44841],
  ["\\frac{x^{i-j}}{2}",18.75516,10.28847,3.44841],
  ["\\frac{1}{x^{i-j}}",18.75516,8.44843,3.44841],
  ["\\frac{x^{n+1}+y^{n+1}}{2}",44.27199,10.81223,3.44841],
  ["\\frac{1}{x^{n+1}+y^{n+1}}",44.27199,8.44843,4.80951],
  ["\\frac{x^{2n}}{2}",15.24155,10.17732,3.44841],
  ["\\frac{1}{x^{2n}}",15.24155,8.44843,3.44841],
  ["\\frac{x^{mn}}{2}",17.97885,9.10788,3.44841],
  ["\\frac{1}{x^{mn}}",17.97885,8.44843,3.44841],
  ["\\frac{x^{ij}-1}{2}",23.57457,10.28745,3.44841],
  ["\\frac{1}{x^{ij}-1}",23.57457,8.44843,4.28175],
  ["\\frac{1+x^{n+1}}{2}",30.50557,10.28847,3.44841],
  ["\\frac{1}{1+x^{n+1}}",30.50557,8.44843,4.28175],
  ["\\frac{x^n+x^{n+1}}{2}",35.95816,10.28847,3.44841],
  ["\\frac{1}{x^n+x^{n+1}}",35.95816,8.44843,4.28175],
  ["\\frac{y^{n+1}}{2}",20.15254,10.81223,3.44841],
  ["\\frac{1}{y^{n+1}}",20.15254,8.44843,4.80951],
  ["\\frac{y^{i+j}}{2}",18.24942,10.81223,3.44841],
  ["\\frac{1}{y^{i+j}}",18.24942,8.44843,4.80951],
  ["\\frac{f^{i+j}}{2}",18.62675,10.81223,3.44841],
  ["\\frac{1}{f^{i+j}}",18.62675,8.44843,4.80951],
  ["\\frac{a^{ik}}{2}",13.77705,10.42732,3.44841],
  ["\\frac{1}{a^{ik}}",13.77705,8.44843,3.57217],
  ["\\frac{x^{ik}}{2}",13.97414,10.42732,3.44841],
  ["\\frac{1}{x^{ik}}",13.97414,8.44843,3.57217],
  ["\\frac{T^{n-1}}{2}",21.9232,10.28847,3.44841],
  ["\\frac{1}{T^{n-1}}",21.9232,8.44843,3.44841],
  ["\\frac{x^{n+1}}{y^{n+1}}",20.38052,10.28847,4.80951],
  ["\\frac{x^{ij}}{y^{ij}}",13.33842,10.28745,4.80951],
  ["\\frac{a^{n+1}-b^{n+1}}{a-b}",43.39592,10.28847,4.28175],
  ["\\left(\\frac{x^{n+1}}{y^{n+1}}\\right)",32.32498,11.50008,6.50009],
  ["\\left(\\frac{x^{12}}{1}\\right)^2",30.67097,13.53899,6.50009]
];
const widths={
  "2": 3.40283,
  "12": 6.80566,
  "n+1": 12.9458,
  "ij": 5.9037,
  "n−1": 13.22356,
  "i+j": 11.04268,
  "i−j": 11.32043,
  "2n": 7.80682,
  "mn": 10.54413,
  "n": 4.40399,
  "ik": 6.53941
};
await test(async(p,k,f,q)=>{
  const peak=[0,0,0,0];
  const verify=(n,actual,ref,tolerance,why)=>{
    const err=Math.abs(actual-ref);
    peak[n]=Math.max(peak[n],err);
    assert.ok(err<tolerance,why);
  };
  await mixedMath(p,q,rows,(a,ref,why)=>{
    verify(0,a.width,ref.width,.055,why);
    if(process.env.RILLMARK_ENGINE!=='firefox'){
      assert.ok(Math.abs(a.above-ref.above)<.05,why);
      assert.ok(Math.abs(a.below-ref.below)<.05,why);
    }
    const up=Math.max(0,ref.above-11.8)*a.unit,down=Math.max(0,ref.below-4.7)*a.unit;
    assert.ok(Math.abs(a.before-a.line-up)<1&&Math.abs(a.after-a.line-down)<1,why);
  });
  const sets=await q('#paper math').evaluateAll(async terms=>{
    const rect=t=>t.getBoundingClientRect();
    const mark=t=>t.appendChild(document.createElementNS(t.namespaceURI,'mspace'));
    const out=[];
    for(const px of [16,24,32,48]){
      for(const m of terms)m.style.fontSize=px+'px';
      rect(terms[0]);await document.fonts.ready;
      out.push(terms.map(m=>[...m.querySelectorAll('.rm-frac-power > msup')].map(s=>{
        const [base,label]=s.children;
        const lower=s.closest('mfrac').lastElementChild.contains(s);
        const a=mark(base),b=mark(label);
        const rise=10*(rect(a).top-rect(b).top)/px;
        a.remove();b.remove();
        return {text:label.textContent,px,lower,rise,
          width:10*rect(label).width/px,
          size:10*parseFloat(getComputedStyle(label).fontSize)/px};
      })));
    }
    return out;
  });
  for(const group of sets){
    assert.equal(group.length,rows.length);
    for(const [i,labels] of group.entries()){
      const tex=rows[i][0],why=JSON.stringify({tex,labels});
      const ref=[...tex.split('\\right')[0].matchAll(/\^(?:\{([^}]+)\}|(\w))/g)]
        .map(m=>(m[1]||m[2]).replaceAll('-','−'));
      assert.ok(ref.length>0);
      assert.deepEqual(labels.map(e=>e.text),ref,why);
      for(const s of labels){
        assert.ok(Math.abs(s.size-5)<.01,why);
        if(s.text.length>1)verify(1,s.width,widths[s.text],.045,why);
        verify(s.lower?3:2,s.rise,s.lower?1.99998:3.01779,.025,why);
      }
    }
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log('Fraction power errors in pt: overall / label / numerator / denominator',peak);
});
console.log('Compound powers in fractions preserve small optical widths and switch to cramped lift in the denominator');
