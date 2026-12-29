import assert from 'node:assert/strict';
import {mixedMath} from './mixed-math.mjs';
import {fenceInk} from './fence-ink.mjs';

// Columns: TeX source, textstyle width / height / depth (pt), then
// the width before the outer exponent (or null) and the superscripts
// and subscripts attached to full-sized letters within the signs.
export async function termFences(page,q,rows,label){
  const peak=[0,0,0,0,0,0,0];
  function compare(i,actual,wanted,cap,why){
    const error=Math.abs(actual-wanted);
    peak[i]=Math.max(peak[i],error);
    assert.ok(error<cap,JSON.stringify({i,actual,wanted,why}));
  }
  await mixedMath(page,q,rows,(a,ref,why)=>{
    compare(0,a.width,ref.width,.075,why);
    if(process.env.RILLMARK_ENGINE!=='firefox'){
      assert.ok(Math.abs(a.above-ref.above)<.05&&Math.abs(a.below-ref.below)<.05,why);
    }
    const before=Math.max(0,ref.above-11.8)*a.unit,after=Math.max(0,ref.below-4.7)*a.unit;
    assert.ok(Math.abs(a.before-a.line-before)<1&&Math.abs(a.after-a.line-after)<1,why);
  });
  // A descending j can extend beyond a natural sign without forcing
  // the next size. A tall fraction can require an 18pt sign instead.
  const signDepth=d=>d<3?2.5:d<5?3.50006:6.50009;
  const ink=await fenceInk(q,label,60,370,96);
  assert.equal(ink.length,rows.length);
  for(const [i,v] of ink.entries()){
    const [tex,width,,depth,base]=rows[i],target=signDepth(depth);
    const why=JSON.stringify({tex,v});
    assert.equal(v.bars.length,tex.includes('\\lVert')?4:2,why);
    assert.equal(v.power!==null,base!==null,why);
    if(v.power)assert.ok(v.power[0]>v.bars.at(-1)[1]&&v.power[2]>target+5,why);
    for(const [left,right,h,d] of v.bars){
      compare(1,h,5+target,.2,why);
      compare(1,d,target,.2,why);
      assert.ok(left>0&&right<width,why);
    }
  }
  const groups=await q('#paper math').evaluateAll(async terms=>{
    const rect=e=>e.getBoundingClientRect();
    const mark=e=>e.appendChild(document.createElementNS(e.namespaceURI,'mspace'));
    const rows=[];
    for(const px of [16,24,32,48]){
      for(const t of terms)t.style.fontSize=px+'px';
      rect(terms[0]);await document.fonts.ready;
      const measure=tag=>{
        const [base,script]=tag.children;
        const a=mark(base),b=mark(script);
        const x=10*(rect(script).left-rect(base).left)/px;
        const rise=10*(rect(a).top-rect(b).top)/px;
        a.remove();b.remove();
        return {x,rise,width:10*rect(script).width/px,text:base.textContent+(tag.localName==='msub'?'_':'^')+script.textContent};
      };
      rows.push(terms.map(t=>{
        const inner=[...t.querySelectorAll('.rm-single-index > msub,.rm-inline-power > msup')].map(measure);
        const outside=t.querySelector('.rm-fence-power > msup');
        return {px,inner,outer:outside?measure(outside):null};
      }));
    }
    return rows;
  });
  for(const group of groups){
    assert.equal(group.length,rows.length);
    for(const [i,v] of group.entries()){
      const [tex,,,depth,base,terms]=rows[i],why=JSON.stringify({tex,v});
      assert.deepEqual(v.inner.map(l=>l.text),terms,why);
      for(const inner of v.inner){
        if(inner.text[1]==='_')compare(2,inner.rise,-1.5,.035,why);
        else compare(3,inner.rise,3.62892,.035,why);
      }
      if(base===null){assert.equal(v.outer,null,why);continue}
      compare(4,v.outer.x,base,.065,why);
      compare(6,v.outer.width,rows[i][1]-base-.5,.055,why);
      compare(5,v.outer.rise,5+signDepth(depth)-162018/65536,.03,why);
    }
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log('Fenced terms (pt), width / tips / sub / sup / outer x / outer rise / outer width',peak);
}
