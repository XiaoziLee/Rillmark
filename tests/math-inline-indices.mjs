import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// TeX Live 2026, 10pt article and amsmath. Width, height and depth of
// \setbox0=\hbox{$\textstyle ...$}. Keep descenders on both sides of _.
const rows=[
  ["x_n",11.1586,4.30554,1.49998],
  ["x_i",9.04456,4.30554,1.49998],
  ["x_j",9.92883,4.30554,2.86108],
  ["x_k",10.63544,4.30554,1.49998],
  ["x_1",10.2014,4.30554,1.49998],
  ["a_n",10.72922,4.30554,1.49998],
  ["b_n",9.73499,6.94444,1.49998],
  ["f_n",10.33919,6.94444,1.94444],
  ["i_n",8.88846,6.59525,1.49998],
  ["j_n",9.56139,6.59525,1.94444],
  ["p_n",10.47458,4.30554,1.94444],
  ["q_n",9.90746,4.30554,1.94444],
  ["t_n",9.05444,6.15079,1.49998],
  ["y_n",10.34615,4.30554,1.94444],
  ["T_n",11.28708,6.83331,1.49998],
  ["Q_n",13.34888,6.83331,1.94444],
  ["p_j",9.24481,4.30554,2.86108],
  ["y_j",9.11638,4.30554,2.86108],
  ["f_j",9.10942,6.94444,2.86108],
  ["f_i",8.22514,6.94444,1.94444],
  ["A_0",11.98615,6.83331,1.49998],
  ["v_k",9.7674,4.30554,1.49998],
  ["n_2",10.48848,4.30554,1.49998],
  ["y_1",9.38895,4.30554,1.94444],
  ["x_n + y_n = z_n",57.15393,5.83333,1.94444],
  ["a_n + b_n",32.68634,6.94444,1.49998]
];
await test(async(p,k,f,q)=>{
  await mixedMath(p,q,rows,(actual,ref,message)=>{
    assert.ok(Math.abs(actual.width-ref.width)<.12,message);
    if(process.env.RILLMARK_ENGINE!=='firefox'){
      assert.ok(Math.abs(actual.above-ref.above)<.32,message);
      assert.ok(Math.abs(actual.below-ref.below)<.09,message);
    }
    assert.ok(Math.abs(actual.before-actual.line)<1&&Math.abs(actual.after-actual.line)<1,message);
  });
  // The lower index has its own text baseline, independent of the font
  // box a browser reports for the inline formula as a whole.
  const drops=await q('#paper math .rm-single-index > msub').evaluateAll(terms=>terms.map(term=>{
    const [base,index]=term.children;
    const mark=n=>n.appendChild(document.createElementNS(n.namespaceURI,'mspace'));
    const a=mark(base),b=mark(index);
    const dy=b.getBoundingClientRect().top-a.getBoundingClientRect().top;
    a.remove();b.remove();
    return dy*10/parseFloat(getComputedStyle(term).fontSize);
  }));
  assert.equal(drops.length,rows.reduce((n,[tex])=>n+tex.split('_').length-1,0));
  const tolerance=process.env.RILLMARK_ENGINE==='firefox' ? .035 : .34;
  for(const drop of drops)assert.ok(Math.abs(drop-1.5)<tolerance,String(drop));
  // Straddle the 25.44 / 26.50 px rounding boundary for the implicit
  // 4mu and 5mu spaces of + and =. A constant extra margin fails here.
  const expression=rows.findIndex(([tex])=>tex.includes('='));
  const widths=await q('#paper math').nth(expression).evaluate(m=>{
    const para=m.closest('p'),old=para.style.fontSize;
    const result=[16,18,21,23,24,25,26,27,28,30,32].map(size=>{
      para.style.fontSize=size+'px';
      return m.getBoundingClientRect().width*10/parseFloat(getComputedStyle(m).fontSize);
    });
    para.style.fontSize=old;
    return result;
  });
  for(const width of widths)assert.ok(Math.abs(width-rows[expression][1])<.12,JSON.stringify(widths));
});
console.log('Text-style letter and numeral subscripts keep their TeX drop and do not disturb adjacent Chinese lines');
