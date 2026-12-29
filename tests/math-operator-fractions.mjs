import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';

// TeX Live 2026, 10pt article with amsmath. Each 3mu space belongs
// to the operator. No extra glue is due at the end of a fraction.
const rows=[
  ["\\int_0^1\\frac12",19.20555,10.09451,3.5556],
  ["\\int_0^1\\frac12\\,dx",31.79231,10.09451,3.5556],
  ["\\int_0^1\\frac12dx",30.12569,10.09451,3.5556],
  ["\\int_0^1\\frac12+1",36.4277,10.09451,3.5556],
  ["\\int_0^1\\frac12(x)",32.69862,10.09451,3.5556],
  ["\\int_0^1\\frac12\\cdot x",32.14294,10.09451,3.5556],
  ["\\int_0^1\\frac{1}{x}",19.75415,10.09451,3.5556],
  ["\\int_0^1\\frac1x\\,dx",32.34091,10.09451,3.5556],
  ["\\int_0^1\\frac{x}{y}",19.75415,10.09451,4.80951],
  ["\\int_0^1\\frac1x=1",38.08739,10.09451,3.5556],
  ["\\int_0^1\\frac{x_i}{x_j}\\,dx",36.07677,10.09451,5.42062],
  ["\\int_0^1\\frac{x^2}{2}x",29.37225,10.17732,3.5556],
  ["\\int_0^1\\frac{1}{x_i}+1",40.14415,10.09451,4.44841],
  ["\\sum_{i=1}^n\\frac12",32.06267,8.44843,3.44841],
  ["\\sum_{i=1}^n\\frac12\\,dx",44.64943,8.44843,3.44841],
  ["\\sum_{i=1}^n\\frac12dx",42.9828,8.44843,3.44841],
  ["\\sum_{i=1}^n\\frac12+1",49.28482,8.44843,3.44841],
  ["\\sum_{i=1}^n\\frac12(x)",45.55574,8.44843,3.44841],
  ["\\sum_{i=1}^n\\frac12\\cdot x",45.00006,8.44843,3.44841],
  ["\\sum_{i=1}^n\\frac{1}{x}",32.61127,8.44843,3.44841],
  ["\\sum_{i=1}^n\\frac1x\\,dx",45.19803,8.44843,3.44841],
  ["\\sum_{i=1}^n\\frac{x}{y}",32.61127,8.04175,4.80951],
  ["\\sum_{i=1}^n\\frac1x=1",50.9445,8.44843,3.44841],
  ["\\sum_{i=1}^n\\frac{x_i}{x_j}\\,dx",48.93388,8.04175,5.42062],
  ["\\sum_{i=1}^n\\frac{x^2}{2}x",42.22937,10.17732,3.44841],
  ["\\sum_{i=1}^n\\frac{1}{x_i}+1",53.00127,8.44843,4.44841],
  ["\\prod_{k=1}^n\\frac12",32.54243,8.44843,3.44841],
  ["\\prod_{k=1}^n\\frac12\\,dx",45.1292,8.44843,3.44841],
  ["\\prod_{k=1}^n\\frac12dx",43.46257,8.44843,3.44841],
  ["\\prod_{k=1}^n\\frac12+1",49.76459,8.44843,3.44841],
  ["\\prod_{k=1}^n\\frac12(x)",46.0355,8.44843,3.44841],
  ["\\prod_{k=1}^n\\frac12\\cdot x",45.47983,8.44843,3.44841],
  ["\\prod_{k=1}^n\\frac{1}{x}",33.09103,8.44843,3.44841],
  ["\\prod_{k=1}^n\\frac1x\\,dx",45.6778,8.44843,3.44841],
  ["\\prod_{k=1}^n\\frac{x}{y}",33.09103,8.04175,4.80951],
  ["\\prod_{k=1}^n\\frac1x=1",51.42427,8.44843,3.44841],
  ["\\prod_{k=1}^n\\frac{x_i}{x_j}\\,dx",49.41365,8.04175,5.42062],
  ["\\prod_{k=1}^n\\frac{x^2}{2}x",42.70914,10.17732,3.44841],
  ["\\prod_{k=1}^n\\frac{1}{x_i}+1",53.48103,8.44843,4.44841],
  ["2\\int_a^b\\frac12",25.40273,10.4445,3.5556],
  ["2\\int_a^b\\frac12\\,dx",37.98949,10.4445,3.5556],
  ["2\\int_a^b\\frac12dx",36.32286,10.4445,3.5556],
  ["2\\int_a^b\\frac12+1",42.62488,10.4445,3.5556],
  ["2\\int_a^b\\frac12(x)",38.8958,10.4445,3.5556],
  ["2\\int_a^b\\frac12\\cdot x",38.34012,10.4445,3.5556],
  ["2\\int_a^b\\frac{1}{x}",25.95132,10.4445,3.5556],
  ["2\\int_a^b\\frac1x\\,dx",38.53809,10.4445,3.5556],
  ["2\\int_a^b\\frac{x}{y}",25.95132,10.4445,4.80951],
  ["2\\int_a^b\\frac1x=1",44.28456,10.4445,3.5556],
  ["2\\int_a^b\\frac{x_i}{x_j}\\,dx",42.27394,10.4445,5.42062],
  ["2\\int_a^b\\frac{x^2}{2}x",35.56943,10.4445,3.5556],
  ["2\\int_a^b\\frac{1}{x_i}+1",46.34132,10.4445,4.44841]
];

await test(async(p,k,f,q)=>{
  const widths=[];
  await mixedMath(p,q,rows,(a,ref,why)=>{
    widths.push(Math.abs(a.width-ref.width));
    assert.ok(widths.at(-1)<.075,why);
    if(process.env.RILLMARK_ENGINE!=='firefox'){
      assert.ok(Math.abs(a.above-ref.above)<.05,why);
      assert.ok(Math.abs(a.below-ref.below)<.05,why);
    }
    const extra=Math.max(0,ref.below-4.7)*a.unit;
    assert.ok(Math.abs(a.after-a.line-extra)<1,why);
    assert.ok(Math.abs(a.before-a.line)<1,why);
  });
  const positions=await q('#paper math > .rm-operator-frac > mfrac').evaluateAll(async terms=>{
    const result=[],rect=n=>n.getBoundingClientRect();
    for(const size of [16,24,32,48]){
      for(const term of terms)term.closest('math').style.fontSize=size+'px';
      rect(terms[0]);await document.fonts.ready;
      result.push(terms.map(term=>{
        const slot=term.parentElement,op=slot.previousElementSibling,next=slot.nextElementSibling;
        const a=rect(op),b=rect(term);
        const after=next&&['mi','mspace'].includes(next.localName)?rect(next).left-b.right:0;
        return [(b.left-a.right)*10/size,after*10/size];
      }));
    }
    return result;
  });
  const offsets=[];
  for(const group of positions){
    assert.equal(group.length,rows.length);
    for(const [i,[before,after]] of group.entries()){
      offsets.push(Math.max(Math.abs(before),Math.abs(after)));
      assert.ok(offsets.at(-1)<.03,JSON.stringify({tex:rows[i][0],before,after}));
    }
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log('Operator fraction width and adjacent gap errors (pt)',
    Math.max(...widths),Math.max(...offsets));
});
console.log('An operand fraction receives one operator space and no accidental extra adjacent thin space');
