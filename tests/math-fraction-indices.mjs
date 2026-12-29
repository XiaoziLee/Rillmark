import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import {fractionInk} from './helpers/fraction-ink.mjs';
import assert from 'node:assert/strict';

// TeX Live 2026, article 10pt with amsmath. Read \the\wd0, \the\ht0,
// \the\dp0 after \setbox0=\hbox{$\textstyle\frac{a_i}{b_j}$}.
// With \tracingoutput=1 both labels are lowered 1pt. A descending j
// reaches a further .97221pt below the 5pt script baseline.
const rows=[
  ["\\frac{a_i}{b_j}",9.90549,7.11386,5.42062],
  ["\\frac{x_i}{y_j}",10.19144,7.11386,5.42062],
  ["\\frac{1}{x_i}",10.10257,8.44843,4.44841],
  ["\\frac{x_i}{1}",10.10257,7.11386,3.44841],
  ["\\frac{a_1}{a_2}",10.64047,7.11386,4.44841],
  ["\\frac{f_i}{g_j}",10.03714,9.32217,5.42062],
  ["\\frac{T_2}{Q_1}",12.6006,8.88332,4.80951],
  ["\\frac{n_j}{y_k}",11.07918,8.08607,4.80951],
  ["\\frac{x_1+x_2}{2}",25.41403,8.43332,3.44841],
  ["\\frac{1}{a_i+a_j}",24.1179,8.44843,5.42062],
  ["\\frac{x_i-y_i}{x_j+y_j}",24.60094,8.79442,5.42062],
  ["\\frac{A_i}{B_n}",13.3462,8.88332,4.44841],
  ["\\frac{1+x_j}{1-x_j}",20.90672,9.5833,5.42062],
  ["\\frac{x_i}{x^2}",10.83755,7.11386,3.44841],
  ["\\frac{x^2}{x_i}",10.83755,10.17732,4.44841],
  ["\\frac{y_j}{x^2}",10.83755,8.08607,3.44841],
  ["\\frac{x_j+y^n}{x_1+y^2}",26.02023,10.24275,4.80951],
  ["\\tfrac{x_i}{x_j}",10.67058,7.11386,5.42062],
  ["\\frac{x_i}{y_j}+\\frac{z_i}{w_j}",34.33447,7.11386,5.42062],
  ["\\frac{g_i}{h_i}",10.24959,7.47496,4.44841],
  ["\\frac{f_1}{f_2}",10.20218,9.32217,4.80951],
  ["\\frac{A_1-B_1}{A_2+B_2}",28.51181,8.88332,4.44841],
  ["\\frac{a_I}{b_J}",10.75696,7.11943,4.45398],
  ["\\frac{a_0}{b_1}",10.64047,7.11386,4.44841]
];

await test(async(p,k,f,q)=>{
  const widths=[0,0];
  await mixedMath(p,q,rows,(actual,ref,message)=>{
    const pair=ref.tex.split('\\frac').length===3;
    const error=Math.abs(actual.width-ref.width);
    widths[+pair]=Math.max(widths[+pair],error);
    assert.ok(error<(pair ? .12 : .04),message);
    if(process.env.RILLMARK_ENGINE!=='firefox'){
      assert.ok(Math.abs(actual.above-ref.above)<.04,message);
      assert.ok(Math.abs(actual.below-ref.below)<.04,message);
    }
    assert.ok(Math.abs(actual.before-actual.line)<1,message);
    // Descending j may require extra leading below this line. Give the
    // formula its depth beyond the reader's usual ~.47em clearance.
    const extra=Math.max(0,ref.below-4.7)*actual.unit;
    assert.ok(Math.abs(actual.after-actual.line-extra)<1,message);
  });
  const scripts=await q('#paper .rm-frac-index > msub').evaluateAll(async terms=>{
    const rect=n=>n.getBoundingClientRect();
    const mark=n=>n.appendChild(document.createElementNS(n.namespaceURI,'mspace'));
    const result=[];
    for(const px of [16,24,32,48]){
      for(const term of terms)term.closest('math').style.fontSize=px+'px';
      rect(terms[0]);await document.fonts.ready;
      result.push(terms.map(term=>{
        const [base,exp]=term.children;
        const denom=term.closest('mfrac').lastElementChild.contains(term);
        const a=mark(base),b=mark(exp);
        const metrics=[rect(a).top-rect(b).top,rect(exp).left-rect(base).left,
          parseFloat(getComputedStyle(base).fontSize),parseFloat(getComputedStyle(exp).fontSize),
          rect(term.parentElement).width].map(n=>n*10/px);
        a.remove();b.remove();
        return [term.textContent,denom,...metrics];
      }));
    }
    return result;
  });
  const expected=rows.reduce((n,[expr])=>n+expr.split('_').length-1,0);
  const peak=[0,0];
  for(const measures of scripts){
    assert.equal(measures.length,expected);
    for(const row of measures){
      const [term,denom,rise,x,base,label,w]=row;
      // TeX shifts the full 5pt label below the 7pt base far enough
      // for its top to stay under 80% of the base font's x-height.
      const drop=/[bdfhkl]/.test(term[1])?1.06111:/[A-Z]/.test(term[1])?1.00557:1;
      const error=Math.abs(rise+drop);
      peak[+denom]=Math.max(peak[+denom],error);
      const why=JSON.stringify(row);
      assert.ok(error<.025,why);
      assert.ok(Math.abs(base-7)<.01&&Math.abs(label-5)<.01,why);
      // f loses its italic correction before i. The stronger distinction
      // between a_i and f_i comes from the base, not a narrower script.
      if(term==='ai'||term==='fi'){
        const width=term==='ai'?4.33765:3.89937;
        assert.ok(Math.abs(x-width)<.025&&Math.abs(w-width-3.16785)<.025,why);
      }
    }
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log('Width errors and upper/lower drops',widths,peak);
  const [[it,ib],[jt,jb]]=await fractionInk(p,'msub');
  // A 5pt j descends .97221pt farther than i. At 64 CSS px the two
  // painted heights should differ by about six pixels.
  assert.ok(Math.abs((jb-jt)-(ib-it)-.97221*6.4)<2,JSON.stringify({it,ib,jt,jb}));
});console.log('Inline fractional subscripts retain italic corrections, descender clearance and script size in prose and HTML');
