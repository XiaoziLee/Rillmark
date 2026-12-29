import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import {fenceInk} from './helpers/fence-ink.mjs';

// TeX Live 2026, article 10pt, amsmath. Textstyle hbox dimensions.
// These 7pt outer scripts sit 2.47221pt below the top of the nucleus.
// The nucleus can extend above both visible signs.
const rows=[
  ["\\left(\\frac{a}{b}\\right)^2",20.39049,10.53896,3.50006],
  ["\\left(\\frac{1}{2}\\right)^2",20.03897,10.53896,3.50006],
  ["\\left(\\frac{x}{y}\\right)^2",23.36531,13.53899,6.50009],
  ["\\left(\\frac{1}{n}\\right)^n",21.95337,9.04173,3.50006],
  ["\\left(\\frac{a}{b}\\right)^n",21.34769,9.04173,3.50006],
  ["\\left(\\frac{x}{y}\\right)^n",24.32251,12.04176,6.50009],
  ["\\left[\\frac{1}{2}\\right]^2",19.20563,10.53896,3.50006],
  ["\\left[\\frac{x}{y}\\right]^n",21.82251,12.04176,6.50009],
  ["\\left(1+\\frac{1}{n}\\right)^n",39.17552,9.04173,3.50006],
  ["\\left(1-\\frac{1}{n}\\right)^n",39.17552,9.04173,3.50006],
  ["\\left(1+\\frac{x}{n}\\right)^n",39.17552,9.04173,3.50006],
  ["\\left(1+\\frac1n\\right)^2",38.21832,10.53896,3.50006],
  ["\\left(1+\\frac1x\\right)^x",38.35832,9.04173,3.50006],
  ["\\left(\\frac ab+\\frac ba\\right)^2",39.35027,10.83733,3.50006],
  ["\\left(x+\\frac yz\\right)^2",38.297,10.53896,3.50006],
  ["\\left(\\frac{1+x}{1-x}\\right)^2",33.60146,13.53899,6.50009],
  ["\\left(\\frac{x^2}{2}\\right)^3",27.26814,13.53899,6.50009],
  ["\\left(\\frac1x-\\frac1y\\right)^n",43.25139,12.04176,6.50009],
  ["\\left|\\frac{x}{y}\\right|^2",18.08751,13.539,6.50009],
  ["\\left\\lVert\\frac{x}{y}\\right\\rVert^2",22.532,13.539,6.50009],
  ["\\left\\{\\frac{a}{b}\\right\\}^3",22.89049,10.53896,3.50006],
  ["\\left\\langle\\frac{u}{v}\\right\\rangle^p",21.19485,9.04173,3.50006],
  ["\\left(\\frac{a^n}{n}\\right)^2",25.29448,11.14679,3.50006]
];

await test(async(p,k,f,q)=>{
  const widths=[];
  await mixedMath(p,q,rows,(actual,ref,why)=>{
    widths.push(Math.abs(actual.width-ref.width));
    assert.ok(widths.at(-1)<.075,why);
    if(process.env.RILLMARK_ENGINE!=='firefox'){
      assert.ok(Math.abs(actual.above-ref.above)<.05,why);
      assert.ok(Math.abs(actual.below-ref.below)<.05,why);
    }
    const after=Math.max(0,ref.below-4.7)*actual.unit;
    const before=Math.max(0,ref.above-11.8)*actual.unit;
    assert.ok(Math.abs(actual.before-actual.line-before)<1,why);
    assert.ok(Math.abs(actual.after-actual.line-after)<1,why);
  });
  const ink=await fenceInk(q,'fence-exponents',60,320,96);
  assert.equal(ink.length,rows.length);
  const tips=[];
  for(const [i,v] of ink.entries()){
    const [tex,width,height,depth]=rows[i],why=JSON.stringify({tex,v});
    assert.equal(v.bars.length,tex.includes('\\lVert')?4:2,why);
    assert.ok(v.top+1<v.rule[0]&&v.rule[0]<v.rule[1]&&v.rule[1]+1<v.bottom,why);
    assert.ok(Number.isFinite(v.top)&&Number.isFinite(v.bottom),why);
    // Require a real painted exponent to the right of the closing
    // sign. A reserved but unpainted MathML box is insufficient.
    assert.ok(v.power,why);
    const [start,end,top,bottom]=v.power;
    assert.ok(start>v.bars.at(-1)[1]&&end<width+.1,why);
    assert.ok(Math.abs(top-height)<.5&&top-bottom>2.25,why);
    for(const [left,right,h,d] of v.bars){
      tips.push(Math.abs(h-5-depth),Math.abs(d-depth));
      assert.ok(tips.at(-2)<.2&&tips.at(-1)<.2,why);
      assert.ok(left>0&&right<width,why);
    }
  }
  const lifts=await q('#paper .rm-fence-power > msup').evaluateAll(async terms=>{
    const rect=n=>n.getBoundingClientRect();
    const mark=n=>n.appendChild(document.createElementNS(n.namespaceURI,'mspace'));
    const result=[];
    for(const size of [16,24,32,48]){
      for(const term of terms)term.closest('math').style.fontSize=size+'px';
      rect(terms[0]);await document.fonts.ready;
      for(const term of terms){
        const [base,exp]=term.children;
        const a=mark(base),b=mark(exp);
        const dy=(rect(a).top-rect(b).top)*10/size;
        const dx=(rect(exp).left-rect(base).right)*10/size;
        a.remove();b.remove();
        result.push({dy,dx});
      }
    }
    return result;
  });
  assert.equal(lifts.length,rows.length*4);
  const errors=[];
  for(const [i,{dy,dx}] of lifts.entries()){
    const [tex,,height]=rows[i%rows.length];
    const glyph=/\d$/.test(tex)?4.51111:3.01389;
    const why=JSON.stringify({tex,dy,dx});
    errors.push(Math.abs(height-glyph-dy));
    assert.ok(errors.at(-1)<.025,why);
    assert.ok(Math.abs(dx)<.04,why);
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log('Outer power width, sign and lift errors (pt)',
    Math.max(...widths),Math.max(...tips),Math.max(...errors));
});
console.log('Powers attach to the outermost fraction or sum, with TeX advance and script drop');
