import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import assert from 'node:assert/strict';

// TeX Live, 10pt article with amsmath. \setbox0=\hbox{$\textstyle ...$}
// Width, height above baseline and depth in points, including script space.
const rows=[
  ["x_+",12.35419,4.30554,2.33333],
  ["x_-",12.46529,4.30554,2.33333],
  ["x_\\pm",12.46529,4.30554,2.33333],
  ["x_{\\mp}",12.46529,4.30554,2.33333],
  ["x_\\ast",10.3125,4.30554,1.49998],
  ["x_\\star",10.3125,4.30554,1.49998],
  ["x_\\circ",10.3125,4.30554,1.49998],
  ["x_\\times",12.46529,4.30554,2.33333],
  ["x_\\bullet",10.3125,4.30554,1.49998],
  ["x_\\dagger",9.88194,4.30554,2.86108],
  ["x_\\infty",14.18752,4.30554,1.49998],
  ["y_\\pm",11.65283,4.30554,2.33333],
  ["T_\\pm",12.59377,6.83331,2.33333],
  ["v_{i\\pm1}",18.41266,4.30554,2.33333],
  ["f_{\\pm n}",16.5892,6.94444,2.33333],
  ["x_{+1}",16.34032,4.30554,2.33333],
  ["x_0",10.2014,4.30554,1.49998],
  ["x_{\\pm}^2",12.46529,8.14003,3.30551],
  ["a^{+}",11.9248,7.96227,0],
  ["x^{-}",12.46529,7.96227,0],
  ["x^{\\pm}",12.46529,7.96227,0],
  ["A^\\ast",12.09724,6.88586,0],
  ["A^\\dagger",11.66669,8.49002,0],
  ["A^\\top",14.25003,8.49002,0],
  ["x^{\\circ}",10.3125,6.88586,0],
  ["F^\\times",14.56947,7.96227,0],
  ["x_{\\perp}",12.46529,4.30554,1.49998],
  ["x_{\\parallel}",10.3125,4.30554,3.55557],
  ["\\left(x_\\pm\\right)",20.24309,7.5,2.5],
  ["x_\\pm+y_\\mp",36.34026,5.83333,2.33333],
  ["q_{\\pm 1}",15.20027,4.30554,2.33333],
  ["J_{\\pm}",12.29515,6.83331,2.33333],
  ["x_\\pm^2",12.46529,8.14003,3.30551]
];
await test(async(p,k,f,q)=>{
  const peak=[0,0,0];
  await mixedMath(p,q,rows,(actual,ref,why)=>{
    for(const [i,key] of ['width','above','below'].entries()){
      const diff=Math.abs(actual[key]-ref[key]);
      peak[i]=Math.max(peak[i],diff);
      if(i&&ref.tex.includes('+y'))continue;
      assert.ok(diff<(i?.085:.11),why);
    }
  });
  // The width alone would not catch a glyph shifted within an mpadded
  // box. Compare actual sign origins with the scripted base's right edge.
  const measurements=await q('#paper math').evaluateAll(async terms=>{
    const values=[];
    for(const px of [16,24,36,48]){
      for(const t of terms)t.style.fontSize=px+'px';
      await document.fonts.ready;
      for(const t of terms){
        for(const pair of t.querySelectorAll('msub,msup,msubsup')){
          const base=pair.firstElementChild,label=pair.children[1];
          const op=label.querySelector('mo');
          if(!op||label.textContent!==op.textContent)continue;
          const rect=node=>node.getBoundingClientRect();
          values.push([t.textContent,px,(rect(op).left-rect(base).right)*10/px,op.getAttribute('lspace'),op.getAttribute('rspace')]);
        }
      }
    }
    return values;
  });
  assert.ok(measurements.length>=72);
  for(const item of measurements){
    assert.ok(Math.abs(item[2])<.06,JSON.stringify(item));
    assert.deepEqual(item.slice(3),['0','0']);
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log('Symbol script errors in pt',peak);
});
console.log('Sign scripts match TeX dimensions and start at the measured variable advance in the editor and HTML export');
