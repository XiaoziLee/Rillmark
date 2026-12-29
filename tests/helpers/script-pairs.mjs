import assert from 'node:assert/strict';
import {mixedMath} from './mixed-math.mjs';

// References in pt from separate TeX Live 2026 boxes (10pt article).
// Horizontal offsets: measure the variable with only that label, then
// subtract the scriptstyle label width and a terminal 0.5 pt.
// Vertical shifts: use the same labels on x. Subtract the label depth
// from the total depth and the exponent height from the total height.
// Columns: lower x, upper x, drop below baseline, rise above baseline.
const labels={
  "x_i^2":[5.71528,5.71527,2.60292,3.62892],
  "x_j^2":[5.71527,5.71527,2.60292,3.62892],
  "a_i^k":[5.28589,5.28588,2.60292,3.62892],
  "f_i^2":[4.89586,5.97226,2.60292,3.62892],
  "a_j^j":[5.28589,5.28589,2.78741,4.80552],
  "x_1^2":[5.71527,5.71527,2.4821,3.62892],
  "y_0^n":[4.90282,5.2616,2.4821,3.62891],
  "a_ij^k":[5.28589,5.28588,2.60292,3.62892],
  "x_i+1^2":[5.71527,5.71527,2.60292,3.62892],
  "x_i^n+1":[5.71528,5.71528,2.78741,4.27777],
  "y_i^2":[4.90282,5.2616,2.60292,3.62892],
  "y_j^2":[4.90282,5.2616,2.60292,3.62892],
  "a_i^i":[5.28589,5.28589,2.60292,3.62892],
  "x_k^n":[5.71527,5.71527,2.83209,3.62891],
  "x_0^0":[5.71527,5.71527,2.4821,3.62892],
  "y_j^n":[4.90282,5.2616,2.60292,3.62891],
  "x_n^n":[5.71527,5.71527,2.47217,3.62891],
  "T_i^2":[5.84375,7.23265,2.60292,3.62892],
  "x_i^j":[5.71528,5.71527,2.78741,4.80552],
  "x_j^j":[5.71527,5.71527,2.78741,4.80552],
  "T_j^j":[5.84375,7.23265,2.78741,4.80552],
  "f_j^k":[4.89586,5.97226,2.60292,3.62892],
  "a_ij^n+1":[5.28589,5.28589,2.78741,4.27777],
  "a_n^2n−1":[5.28589,5.28589,2.47217,3.62892],
  "x_n−1^n+1":[5.71527,5.71528,2.6666,4.27777],
  "f_n+1^2n":[4.89586,5.97226,2.4821,3.62892],
  "x_12^23":[5.71527,5.71527,2.4821,3.62892],
  "x_ij^2k":[5.71527,5.71527,2.60292,3.62892],
  "x_in^mn":[5.71527,5.71527,2.60292,3.62891],
  "A_ij^k+1":[7.50001,7.50002,2.78741,4.27777],
  "x_ij^2":[5.71527,5.71527,2.60292,3.62892],
  "y_ij^2":[4.90281,5.2616,2.60292,3.62892],
  "x_i+1^n+1":[5.71527,5.71528,2.78742,4.27777],
  "y_j−1^n−1":[4.90282,5.2616,2.78741,4.27777]
};

export async function scriptPairs(page,q,rows,positions=labels){
  const peak=[0,0,0,0,0];
  function check(i,actual,wanted,cap,why){
    const delta=Math.abs(actual-wanted);
    peak[i]=Math.max(peak[i],delta);
    assert.ok(delta<cap,why);
  }
  await mixedMath(page,q,rows,(actual,ref,why)=>{
    check(0,actual.width,ref.width,.10,why);
    if(process.env.RILLMARK_ENGINE!=='firefox'){
      assert.ok(Math.abs(actual.above-ref.above)<.055,why);
      assert.ok(Math.abs(actual.below-ref.below)<.055,why);
    }
    // Ordinary paired labels fit the existing line. An 18pt sign
    // extends beyond the 11.8 / 4.7pt strut of the mixed-text theme.
    const before=Math.max(0,ref.above-11.8)*actual.unit;
    const after=Math.max(0,ref.below-4.7)*actual.unit;
    assert.ok(Math.abs(actual.before-actual.line-before)<1&&Math.abs(actual.after-actual.line-after)<1,why);
  });
  const groups=await q('#paper math').evaluateAll(async terms=>{
    const rect=t=>t.getBoundingClientRect();
    const mark=t=>t.appendChild(document.createElementNS(t.namespaceURI,'mspace'));
    const result=[];
    for(const px of [16,24,32,48]){
      for(const t of terms)t.style.fontSize=px+'px';
      rect(terms[0]);await document.fonts.ready;
      result.push(terms.map(t=>[...t.querySelectorAll('.rm-inline-pair > msubsup')].map(node=>{
        const [base,low,high]=node.children;
        const key=base.textContent+'_'+low.textContent+'^'+high.textContent;
        const a=mark(base),b=mark(low),c=mark(high);
        const x=rect(base).left,y=rect(a).top;
        const values=[rect(low.firstElementChild).left-x,rect(high.firstElementChild).left-x,
          rect(b).top-y,y-rect(c).top].map(v=>10*v/px);
        a.remove();b.remove();c.remove();
        return {key,values,px};
      })));
    }
    return result;
  });
  for(const measurements of groups){
    assert.equal(measurements.length,rows.length);
    for(const [i,entries] of measurements.entries()){
      const tex=rows[i][0],why=JSON.stringify({tex,entries});
      const expected=[...tex.matchAll(/[A-Za-z]_(?:\{[^}]+\}|[A-Za-z0-9])\^(?:\{[^}]+\}|[A-Za-z0-9])/g)]
        .map(m=>m[0].replaceAll(/[{}]/g,'').replaceAll('-','−'));
      assert.ok(expected.length,why);
      assert.deepEqual(entries.map(ent=>ent.key),expected,why);
      for(const {key,values} of entries){
        const ref=positions[key];
        assert.ok(ref,why);
        values.forEach((v,i)=>check(i+1,v,ref[i],.03,why));
      }
    }
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log('Pair errors in pt: formula / lower x / upper x / drop / rise',peak);
}
