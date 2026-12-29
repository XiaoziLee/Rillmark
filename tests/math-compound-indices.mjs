import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';

// TeX Live 2026, 10pt article + amsmath. Numerator and denominator
// indices are in 5pt type (scriptscriptstyle), including the signs.
const rows=[
  ["\\frac{x_{ij}}{y_j}",13.33842,8.08607,5.42062],
  ["\\frac{a_{ij}}{b_{ij}}",13.14134,8.08607,5.42062],
  ["\\frac{x_{i+1}}{x_i}",18.64438,7.94722,4.44841],
  ["\\frac{x_i}{x_{i+1}}",18.64438,7.11386,5.28177],
  ["\\frac{x_{i-1}}{x_j}",18.92213,7.94722,5.42062],
  ["\\frac{x_j}{x_{j-1}}",19.49014,8.08607,5.42062],
  ["\\frac{a_{ik}}{b_{ij}}",13.77705,7.17497,5.42062],
  ["\\frac{a_{12}}{b_{21}}",14.0433,7.11386,4.44841],
  ["\\frac{a_{10}}{b_{20}}",14.0433,7.11386,4.44841],
  ["\\frac{a_{11}+a_{22}}{2}",31.82553,8.43332,3.44841],
  ["\\frac{a_{11}-a_{12}}{a_{21}}",31.93663,8.43332,4.44841],
  ["\\frac{1}{x_{n+1}}",20.38052,8.44843,5.28177],
  ["\\frac{x_{n+1}}{1}",20.38052,7.94722,3.44841],
  ["\\frac{f_{n+1}}{f_n}",19.74515,9.79443,4.80951],
  ["\\frac{x_{i-1}+x_{i+1}}{2}",41.30544,9.26668,3.44841],
  ["\\frac{y_{i+1}-y_i}{x_{i+1}-x_i}",32.59697,9.26668,5.28177],
  ["\\frac{f_{ij}}{g_{ij}}",12.70499,9.93329,5.42062],
  ["\\frac{x_{i+k}}{x_{i-k}}",19.39087,8.00833,5.34288],
  ["\\frac{x_{ij}}{y_{jk}}",14.063,8.08607,5.48174],
  ["\\frac{x_{i+j}}{x_{ij}}",18.4774,8.08607,5.42062],
  ["\\frac{x_{ij}}{x_{i+j}}",18.4774,8.08607,5.42062],
  ["\\frac{a_{n-1}}{a_{n+1}}",20.4612,7.94722,5.28177],
  ["\\frac{x_{n-1}}{x_{n+1}}",20.65828,7.94722,5.28177],
  ["\\frac{a_{jk}}{b_{ji}}",14.34506,8.14719,5.42062],
  ["\\frac{a_{ij}}{b_{jk}}",13.52408,8.08607,5.48174],
  ["\\frac{a_{k-1}}{a_{k+1}}",19.92877,8.00833,5.34288],
  ["\\frac{v_{i+1}}{v_i}",18.10968,7.94722,4.44841],
  ["\\frac{x_{i+j}}{x_{i-j}}",18.75516,8.08607,5.42062],
  ["\\frac{x_{i+j}}{x_{j+1}}",19.21239,8.08607,5.42062],
  ["\\frac{a_{ii}}{a_{jj}}",13.70935,7.11386,5.42062],
  ["\\frac{a_{ij}}{a_{ji}}",13.14134,8.08607,5.42062],
  ["\\frac{a_k}{a_k}",11.1092,7.17497,4.50952],
  ["\\frac{a_N}{a_N}",13.1613,7.11943,4.45398],
  ["\\frac{a_{i+K}}{a_{i-K}}",21.35701,7.95279,5.28734],
  ["\\frac{a_{i+k}}{a_{i-k}}",19.19379,8.00833,5.34288],
  ["\\frac{a_{jk}}{a_{kj}}",14.34506,8.14719,5.48174]
];
const advances={
  'i+K':13.84161,
  'i-K':14.11937,
  'kj':7.10742,
  '10':6.80566,
  '11':6.80566,
  '12':6.80566,
  '20':6.80566,
  '21':6.80566,
  '22':6.80566,
  'ij':5.9037,
  'i+1':11.20966,
  'i-1':11.48741,
  'j-1':12.05542,
  'ik':6.53941,
  'n+1':12.9458,
  'i+k':11.67839,
  'i-k':11.95615,
  'jk':7.10742,
  'i+j':11.04268,
  'n-1':13.22356,
  'ji':5.9037,
  'k-1':12.69113,
  'k+1':12.41338,
  'i-j':11.32043,
  'j+1':11.77766,
  'ii':5.3357,
  'jj':6.47171
};

await test(async(p,k,f,q)=>{
  const errors=[0,0,0];
  await mixedMath(p,q,rows,(a,ref,why)=>{
    const width=Math.abs(a.width-ref.width);
    errors[0]=Math.max(errors[0],width);
    assert.ok(width<.06,why);
    if(process.env.RILLMARK_ENGINE!=='firefox'){
      assert.ok(Math.abs(a.above-ref.above)<.05&&Math.abs(a.below-ref.below)<.05,why);
    }
    const extension=Math.max(0,ref.below-4.7)*a.unit;
    assert.ok(Math.abs(a.before-a.line)<1&&Math.abs(a.after-a.line-extension)<1,why);
  });
  const groups=await q('#paper math').evaluateAll(async terms=>{
    const rect=e=>e.getBoundingClientRect();
    const mark=e=>e.appendChild(document.createElementNS(e.namespaceURI,'mspace'));
    const result=[];
    for(const size of [16,24,32,48]){
      for(const m of terms)m.style.fontSize=size+'px';
      rect(terms[0]);await document.fonts.ready;
      result.push(terms.map(m=>[...m.querySelectorAll('.rm-frac-index > msub')].map(term=>{
        const [base,sub]=term.children,a=mark(base),b=mark(sub);
        const drop=(rect(b).top-rect(a).top)*10/size,width=rect(sub).width*10/size;
        a.remove();b.remove();
        return {drop,width,label:sub.textContent.replaceAll('−','-')};
      })));
    }
    return result;
  });
  for(const group of groups){
    assert.equal(group.length,rows.length);
    for(const [i,cells] of group.entries()){
      const [tex]=rows[i];
      assert.deepEqual(cells.map(c=>c.label),[...tex.matchAll(/_(?:\{([^}]+)\}|(\w))/g)].map(m=>m[1]??m[2]),tex);
      for(const {label,width,drop} of cells){
        const why=JSON.stringify({tex,label,width,drop});
        const expected=/[bdfhkl]/.test(label)?1.06111:/[A-Z]/.test(label)?1.00557:1;
        const offset=Math.abs(drop-expected);
        errors[1]=Math.max(errors[1],offset);
        assert.ok(offset<.025,why);
        if(label.length>1){
          const error=Math.abs(width-advances[label]);
          errors[2]=Math.max(errors[2],error);
          assert.ok(error<.045,why);
        }
      }
    }
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log('Subscript errors (pt), formula / drop / script width',errors);
});
console.log('Compound 5pt subscripts keep their optical width, signs, descenders, and height-dependent drop');
