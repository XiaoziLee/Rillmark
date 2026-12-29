import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {mixedMath} from './helpers/mixed-math.mjs';
import {fenceInk} from './helpers/fence-ink.mjs';

// TeX Live 2026, 10pt article + amsmath. W/H/D in text style.
// The exponent follows the full 7.5pt-high nucleus; subtract the
// 162018sp drop in cmsy7 to find its baseline.
const rows=[
  ["\\left(x+1\\right)^n",36.15855,8.04169,2.5],
  ["\\left(1+x\\right)^n",36.15855,8.04169,2.5],
  ["\\left(x+1\\right)^2",35.20135,9.53891,2.5],
  ["\\left(x-1\\right)^2",35.20135,9.53891,2.5],
  ["\\left(x+y\\right)",30.9768,7.5,2.5],
  ["\\left(y-x\\right)",30.9768,7.5,2.5],
  ["\\left[x+1\\right]",28.493,7.5,2.5],
  ["\\left|x-y\\right|",28.75458,7.5,2.5],
  ["\\left\\lVert x-y\\right\\rVert",33.19904,7.5,2.5],
  ["\\left(1+2\\right)",29.99997,7.5,2.5],
  ["\\left(2-1\\right)",29.99997,7.5,2.5],
  ["\\left(a+b\\right)",29.57748,7.5,2.5],
  ["\\left(a-b\\right)",29.57748,7.5,2.5],
  ["\\left(a+b\\right)^2",34.06361,9.53891,2.5],
  ["\\left(1-x\\right)^n",36.15855,8.04169,2.5],
  ["\\left(x+y\\right)^2",35.46294,9.53891,2.5],
  ["\\left(1+x\\right)^N",38.29996,9.81114,2.5],
  ["\\left(x-1\\right)^m",38.31134,8.04169,2.5],
  ["\\left(x-1\\right)^j",34.92879,9.65973,2.5],
  ["\\left(x+1\\right)^k",35.63539,9.8889,2.5],
  ["\\left[1+x\\right]^n",33.93633,8.04169,2.5],
  ["\\left[1-x\\right]^2",32.97913,9.53891,2.5],
  ["\\left\\{a+b\\right\\}",31.79971,7.5,2.5],
  ["\\left\\{x-y\\right\\}^2",37.68517,9.53891,2.5],
  ["\\left\\langle x+y\\right\\rangle",30.9768,7.5,2.5],
  ["\\left\\langle x+y\\right\\rangle^n",36.42014,8.04169,2.5],
  ["\\left\\lVert x-y\\right\\rVert^2",37.68517,9.53891,2.5],
  ["\\left\\lVert x+y\\right\\rVert^n",38.64236,8.04169,2.5],
  ["\\left\\lVert x\\right\\rVert^2",20.20143,9.53891,2.5],
  ["\\left\\lVert1+x\\right\\rVert",32.93745,7.5,2.5],
  ["\\left(x\\right)^n",18.9364,8.04169,2.5],
  ["\\left[x\\right]^2",15.75697,9.53891,2.5],
  ["\\left[f+b\\right]",28.04163,7.5,2.5],
  ["\\left(f-g\\right)^2",35.58679,9.53891,2.5],
  ["\\left(F+T\\right)^2",39.53818,9.53891,2.5],
  ["\\left(V-W\\right)^n",44.33217,8.04169,2.5],
  ["\\left(1+\\infty\\right)",34.99997,7.5,2.5],
  ["\\left[T-f\\right]^j",35.19618,9.65973,2.5],
  ["\\left(y+g\\right)^j",34.60356,9.65973,2.5],
  ["\\left(x+y\\right)^f",36.16089,9.8889,2.5],
  ["\\left(1+x\\right)^3",35.20135,9.53891,2.5],
  ["\\left(y-z\\right)^n",35.79517,8.04169,2.5],
  ["\\left|x-y\\right|^2",33.2407,9.53891,2.5],
  ["\\left|x+y\\right|^n",34.1979,8.04169,2.5],
  ["\\left|x\\right|^2",15.75697,9.53891,2.5]
];
const scriptWidths={2:3.98613,3:3.98613,f:4.68408,j:3.71356,k:4.42017,m:7.09612,n:4.94333,N:7.08473};

await test(async(p,k,f,q)=>{
  const widths=[],tips=[],rise=[],start=[];
  await mixedMath(p,q,rows,(a,ref,why)=>{
    widths.push(Math.abs(a.width-ref.width));
    assert.ok(widths.at(-1)<.06,why);
    if(process.env.RILLMARK_ENGINE!=='firefox'){
      assert.ok(Math.abs(a.above-ref.above)<.05&&Math.abs(a.below-ref.below)<.05,why);
    }
    assert.ok(Math.abs(a.before-a.line)<1&&Math.abs(a.after-a.line)<1,why);
  });

  const ink=await fenceInk(q,'natural-binomial',60,300);
  assert.equal(ink.length,rows.length);
  for(const [i,v] of ink.entries()){
    const [tex,width]=rows[i],why=JSON.stringify({tex,v});
    assert.equal(v.bars.length,tex.includes('\\lVert')?4:2,why);
    assert.equal(v.power!==null,tex.includes('^'),why);
    if(v.power)assert.ok(v.power[0]>v.bars.at(-1)[1]&&v.power[2]>7.5,why);
    for(const [left,right,h,d] of v.bars){
      tips.push(Math.abs(h-7.5),Math.abs(d-2.5));
      assert.ok(tips.at(-2)<.2&&tips.at(-1)<.2,why);
      assert.ok(left>0&&right<width,why);
    }
  }
  const shifts=await q('#paper math').evaluateAll(async terms=>{
    const rect=n=>n.getBoundingClientRect();
    const mark=n=>n.appendChild(document.createElementNS(n.namespaceURI,'mspace'));
    const result=[];
    for(const size of [16,24,32,48]){
      for(const m of terms)m.style.fontSize=size+'px';
      rect(terms[0]);await document.fonts.ready;
      result.push(terms.map(m=>{
        const power=m.querySelector('.rm-fence-power > msup');
        if(!power)return null;
        const [base,script]=power.children;
        const a=mark(base),b=mark(script);
        const x=(rect(script).left-rect(base).left)*10/size;
        const y=(rect(a).top-rect(b).top)*10/size;
        a.remove();b.remove();return {x,y};
      }));
    }
    return result;
  });
  for(const group of shifts){
    assert.equal(group.length,rows.length);
    for(const [i,shift] of group.entries()){
      const [tex,width]=rows[i];
      if(!tex.includes('^')){assert.equal(shift,null,tex);continue}
      assert.ok(shift,tex);
      const why=JSON.stringify({tex,shift});
      const expected=width-scriptWidths[tex.at(-1)]-.5;
      rise.push(Math.abs(shift.y-(7.5-162018/65536)));
      start.push(Math.abs(shift.x-expected));
      assert.ok(rise.at(-1)<.025&&start.at(-1)<.05,why);
    }
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log('Natural sums (pt), width / tips / rise / start',
    Math.max(...widths),Math.max(...tips),Math.max(...rise),Math.max(...start));
});
console.log('Ordinary binomials use text-sized signs and leave clearance for the exponent');
