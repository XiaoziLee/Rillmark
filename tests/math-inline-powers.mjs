import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// TeX Live 2026, 10pt article and amsmath. Read \the\wd0, \the\ht0,
// \the\dp0 after \setbox0=\hbox{$\textstyle x^2$}, varying the term.
// Digit 2 is 4.51111pt high and 3.98613pt wide in script style. TeX
// therefore places it 8.14003 - 4.51111 = 3.62892pt above the baseline.
const rows=[
  ["x^2",10.2014,8.14003,0],
  ["x^3",10.2014,8.14003,0],
  ["a^2",9.77202,8.14003,0],
  ["b^2",8.77779,8.14003,0],
  ["f^2",10.45839,8.14003,1.94444],
  ["i^2",7.93126,8.14003,0],
  ["j^2",9.17662,8.14003,1.94444],
  ["k^2",10.00697,8.14003,0],
  ["p^2",9.51738,8.14003,1.94444],
  ["q^2",9.30904,8.14003,1.94444],
  ["y^2",9.74773,8.14003,1.94444],
  ["g^2",9.6146,8.14003,1.94444],
  ["A^T",13.79967,8.41226,0],
  ["T^2",11.71878,8.14003,0],
  ["x^n",11.1586,6.6428,0],
  ["b^n",9.73499,6.94444,0],
  ["A^n",12.94334,6.83331,0],
  ["e^x",9.691,6.6428,0],
  ["e^i",7.98555,8.26085,0],
  ["x^j",9.92883,8.26085,0],
  ["e^p",9.27861,6.6428,0],
  ["f^n",11.41559,6.94444,1.94444],
  ["D^3",13.04308,8.14003,0],
  ["W^T",17.133,8.41226,0],
  ["x^2+y^2=z^2",55.08092,8.14003,1.94444],
  ["a^2+b^2",30.77194,8.14003,0.83333],
  ["E=mc^2",38.88536,8.14003,0],
  ["x^2+f^2+T^2",56.82285,8.14003,1.94444],
  ["f^2(x)",23.95146,8.14003,2.5]
];
const widths=[];
await test(async(p,k,f,q)=>{
  await mixedMath(p,q,rows,(actual,ref,message)=>{
    const delta=Math.abs(actual.width-ref.width);
    widths.push(delta);
    // E=mc² also contains the unmodified advances of italic E and m.
    const tolerance=ref.tex==='E=mc^2' ? .75 : ref.tex.length===3 ? .02 : .12;
    assert.ok(delta<tolerance,message);
    if(process.env.RILLMARK_ENGINE!=='firefox'){
      assert.ok(Math.abs(actual.above-ref.above)<.025,message);
      assert.ok(Math.abs(actual.below-ref.below)<.13,message);
    }
    assert.ok(Math.abs(actual.before-actual.line)<.2&&Math.abs(actual.after-actual.line)<.2,message);
  });
  const positions=await q('#paper .rm-inline-power > msup').evaluateAll(async terms=>{
    const mark=n=>n.appendChild(document.createElementNS(n.namespaceURI,'mspace'));
    const output=[];
    for(const px of [16,24,32,48]){
      for(const t of terms)t.closest('math').style.fontSize=px+'px';
      terms[0].getBoundingClientRect();await document.fonts.ready;
      output.push(terms.map(t=>{
        const [base,exp]=t.children,a=mark(base),b=mark(exp);
        const x=base.getBoundingClientRect().left;
        const r=t.parentElement.getBoundingClientRect(),y=a.getBoundingClientRect().top;
        const rise=(a.getBoundingClientRect().top-b.getBoundingClientRect().top)*10/px;
        const advance=(exp.getBoundingClientRect().left-x)*10/px;
        a.remove();b.remove();
        return [t.textContent,rise,advance,(y-r.top)*10/px,(r.bottom-y)*10/px];
      }));
    }
    return output;
  });
  const peak=[0,0,0,0];
  for(const values of positions){
    assert.equal(values.length,rows.reduce((n,[tex])=>n+tex.split('^').length-1,0));
    for(const [i,[term,rise,x,above,below]] of values.entries()){
      const errors=[Math.abs(rise-3.62892)];
      // The upper glyph starts after the italic correction. Check its
      // actual position, plus the padded term (not Gecko's paragraph box).
      const ref=rows[i];
      if(ref&&ref[0].length===3){
        const [,w,h,d]=ref;
        if(term.endsWith('2'))errors[1]=Math.abs(x-(w-4.48613));
        errors[2]=Math.abs(above-h);
        errors[3]=Math.abs(below-d);
      }
      errors.forEach((v,j)=>{
        peak[j]=Math.max(peak[j],v);
        assert.ok(v<.025,JSON.stringify({term,rise,x,above,below,errors}));
      });
    }
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log('Peak width (all, single), rise, x, h and d',
    Math.max(...widths),Math.max(...widths.filter((_,i)=>rows[i%rows.length][0].length===3)),peak);
});
console.log('Short inline powers keep their italic advance and share the TeX baseline after x, f and T in mixed prose and HTML');
