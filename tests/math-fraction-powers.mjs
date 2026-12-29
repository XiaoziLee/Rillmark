import {test} from './browser.mjs';
import {fractionInk} from './helpers/fraction-ink.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// TeX Live 2026, article 10pt with amsmath. Read \the\wd0, \the\ht0,
// \the\dp0 after \setbox0=\hbox{$\textstyle\frac{x^2}{y^2}$}.
// With \tracingoutput=1 the upper 2 is lifted 3.01779pt and
// the lower 2 is lifted 1.99998pt, both at a 5pt optical size.
const rows=[
  ["\\frac{x^2}{y^2}",10.83755,10.17732,4.80951],
  ["\\frac{1}{x^2}",10.83755,8.44843,3.44841],
  ["\\frac{x^2}{1}",10.83755,10.17732,3.44841],
  ["\\frac{1}{y^2}",10.60957,8.44843,4.80951],
  ["\\frac{f^2}{b^2}",10.98691,10.70108,3.44841],
  ["\\frac{1}{1+x^2}",20.9626,8.44843,4.28175],
  ["\\frac{1}{x^2+1}",20.9626,8.44843,4.28175],
  ["\\frac{1+x^2}{1-x^2}",21.0737,10.17732,4.28175],
  ["\\frac{x^2+y^2}{n}",25.18605,10.70108,3.44841],
  ["\\frac{x^2-y^2}{x^2+y^2}",25.29715,10.70108,4.80951],
  ["\\frac{1}{x^n}",11.83871,8.44843,3.44841],
  ["\\frac{x^n}{y^m}",13.34688,9.10788,4.80951],
  ["\\tfrac{a^2}{b^2}",10.64047,10.17732,3.44841],
  ["\\frac{a^2}{b^2}",10.64047,10.17732,3.44841],
  ["\\frac{T^2}{1}",12.10248,10.17732,3.44841],
  ["\\frac{A^T}{B^T}",14.31258,10.37178,3.51663],
  ["\\frac{x^3}{1}",10.83755,10.17732,3.44841],
  ["\\frac{y^3}{x^3}",10.83755,10.70108,3.44841],
  ["\\frac{a^n}{b^m}",12.5568,9.10788,3.44841],
  ["\\frac{x^i}{y^j}",10.4426,10.28745,4.80951],
  ["\\frac{x^p}{x^q}",11.13327,9.10788,3.44841],
  ["\\frac{a^3-b^3}{x^3+y^3}",25.18605,10.17732,4.80951],
  ["\\frac{n^2}{1+n^2}",21.3712,10.17732,4.28175],
  ["\\frac{f^2}{g^2}",10.98691,10.70108,4.80951],
  ["\\frac{a+b}{x^2}",16.39322,8.79842,3.44841],
  ["\\frac{x^2}{a+b}",16.39322,10.17732,4.28175],
  ["\\frac{y^2}{k^2}",10.72299,10.70108,3.44841],
  ["\\frac{x^2}{1}+\\frac{y^2}{1}",33.66927,10.70108,3.44841],
  ["\\frac{1}{x^2}+\\frac{1}{y^2}",33.66927,8.44843,4.80951]
];

await test(async(p,k,f,q)=>{
  const widths=[0,0];
  await mixedMath(p,q,rows,(actual,ref,message)=>{
    const pair=ref.tex.split('\\frac').length===3;
    const error=Math.abs(actual.width-ref.width);
    widths[+pair]=Math.max(widths[+pair],error);
    assert.ok(error<(pair ? .13 : .035),message);
    if(process.env.RILLMARK_ENGINE!=='firefox'){
      assert.ok(Math.abs(actual.above-ref.above)<.04,message);
      assert.ok(Math.abs(actual.below-ref.below)<.04,message);
    }
    assert.ok(Math.abs(actual.before-actual.line)<1&&Math.abs(actual.after-actual.line)<1,message);
  });
  const scripts=await q('#paper .rm-frac-power > msup').evaluateAll(async terms=>{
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
  const expected=rows.reduce((n,[expr])=>n+expr.split('^').length-1,0);
  const peak=[0,0];
  for(const measures of scripts){
    assert.equal(measures.length,expected);
    for(const row of measures){
      const [term,denom,rise,x,base,power,w]=row;
      const error=Math.abs(rise-(denom?1.99998:3.01779));
      peak[+denom]=Math.max(peak[+denom],error);
      const why=JSON.stringify(row);
      assert.ok(error<.025,why);
      assert.ok(Math.abs(base-7)<.01&&Math.abs(power-5)<.01,why);
      if(term==='x2'||term==='y2'){
        const width=term==='x2'?4.53473:4.30674;
        assert.ok(Math.abs(x-width)<.025&&Math.abs(w-width-3.90283)<.025,why);
      }
    }
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log('Width errors and upper/lower lifts',widths,peak);
  const labels=await fractionInk(p,'msup');
  // Latin Modern's 2 paints .666em at script-script size, about 21 px.
  for(const [top,bottom] of labels)assert.ok(Math.abs(bottom-top+1-.666*32)<2,JSON.stringify(labels));
});
console.log('Script and cramped powers in inline fractions keep 5pt digits, distinct lifts and a clear rule through HTML export');
