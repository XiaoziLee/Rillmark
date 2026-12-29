import assert from 'node:assert/strict';
import {mixedMath} from './mixed-math.mjs';

// TeX Live 2026, 10pt article with amsmath. In a separate hbox,
// read the width of the label alone at scriptstyle, with no script space.
export const scriptWidths={
  "12": 7.97226,
  "21": 7.97226,
  "23": 7.97226,
  "100": 11.95839,
  "ij": 6.54285,
  "i+1": 12.95433,
  "i−1": 13.06543,
  "ji": 6.54285,
  "i+j": 12.68176,
  "i−j": 12.79286,
  "ijk": 10.96301,
  "n+1": 15.06837,
  "2n−1": 19.1656,
  "−1": 10.23615,
  "2i": 6.81541,
  "ik": 7.24945,
  "2n": 8.92946,
  "n−1": 15.17947,
  "N+1": 17.20978,
  "k+1": 14.54521,
  "i+2": 12.95433,
  "2n+1": 19.0545,
  "mn": 12.03944,
  "j−1": 13.9497,
  "2k": 8.4063
};

// Measure the baseline and width of the actual 7pt script box. Its
// parent also reserves .5pt terminal space, which the label must not use.
export async function flatScripts(page,q,rows,selector,rise,labels){
  const peak=[0,0,0];
  const check=(i,value,target,tolerance,message)=>{
    const delta=Math.abs(value-target);
    peak[i]=Math.max(peak[i],delta);
    assert.ok(delta<tolerance,message);
  };
  await mixedMath(page,q,rows,(actual,ref,why)=>{
    check(0,actual.width,ref.width,.105,why);
    // A free binary minus in browser MathML has a tight ink box, while
    // TeX assigns it the same height as a plus. Compare full heights on
    // isolated and fenced terms. Check every label's baseline below.
    const freeOp=!ref.tex.startsWith('\\left')&&/[=+-]/.test(ref.tex.replaceAll(/\{[^}]+\}/g,''));
    if(!freeOp&&process.env.RILLMARK_ENGINE!=='firefox'){
      assert.ok(Math.abs(actual.above-ref.above)<.085,why);
      assert.ok(Math.abs(actual.below-ref.below)<.085,why);
    }
    assert.ok(Math.abs(actual.before-actual.line)<1&&Math.abs(actual.after-actual.line)<1,why);
  });
  const groups=await q('#paper math').evaluateAll(async(terms,selector)=>{
    const rect=t=>t.getBoundingClientRect();
    const mark=t=>t.appendChild(document.createElementNS(t.namespaceURI,'mspace'));
    const result=[];
    for(const px of [16,24,32,48]){
      for(const t of terms)t.style.fontSize=px+'px';
      rect(terms[0]);await document.fonts.ready;
      result.push(terms.map(t=>[...t.querySelectorAll(selector)].map(node=>{
        const [base,label]=node.children;
        const a=mark(base),b=mark(label);
        const rise=10*(rect(a).top-rect(b).top)/px;
        a.remove();b.remove();
        return {text:label.textContent,width:10*rect(label).width/px,rise,px};
      })));
    }
    return result;
  },selector);
  for(const group of groups){
    assert.equal(group.length,rows.length);
    for(const [i,entries] of group.entries()){
      const tex=rows[i][0],why=JSON.stringify({tex,entries});
      const expected=[...tex.matchAll(/[_^]\{([a-zA-Z0-9+-]+)\}/g)].map(m=>m[1].replaceAll('-','−'));
      assert.ok(expected.length>0,why);
      assert.deepEqual(entries.map(s=>s.text),expected,why);
      for(const label of entries){
        check(1,label.width,labels[label.text],.048,why);
        check(2,label.rise,rise,.035,why);
      }
    }
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log('Flat script errors in pt, formula / script width / script rise',peak);
}
