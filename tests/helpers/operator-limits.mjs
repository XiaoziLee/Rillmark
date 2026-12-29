import assert from 'node:assert/strict';
import {mixedMath} from './mixed-math.mjs';

// The first four columns use \textstyle and the rest are the widths of
// individual \scriptstyle limits in the same TeX Live 2026 article.
// An absent limit should have no box. Measure both scripts, including
// the shorter one that cannot be detected from the whole formula width.
export async function operatorLimits(page,q,rows){
  const maxima=[0,0,0,0];
  const check=(error,cap,i,why)=>{
    maxima[i]=Math.max(maxima[i],Math.abs(error));
    assert.ok(Math.abs(error)<cap,why);
  };
  await mixedMath(page,q,rows,(a,ref,why)=>{
    check(a.width-ref.width,.07,0,why);
    // Gecko's math element includes minimum line metrics. Individual
    // mpadded boxes below carry the exact operator extents in all engines.
    if(process.env.RILLMARK_ENGINE!=='firefox'){
      assert.ok(Math.abs(a.above-ref.above)<.06&&Math.abs(a.below-ref.below)<.06,why);
    }
    const extension=Math.max(0,ref.below-4.7)*a.unit;
    assert.ok(Math.abs(a.before-a.line)<1&&Math.abs(a.after-a.line-extension)<1,why);
  });
  const groups=await q('#paper math').evaluateAll(async terms=>{
    const rect=e=>e.getBoundingClientRect();
    const marker=e=>e.appendChild(document.createElementNS(e.namespaceURI,'mspace'));
    const result=[];
    for(const size of [16,24,32,48]){
      for(const t of terms)t.style.fontSize=size+'px';
      rect(terms[0]);await document.fonts.ready;
      result.push(terms.map(t=>[...t.querySelectorAll('.rm-inline-series,.rm-inline-integral')].map(box=>{
        const op=box.firstElementChild,sign=op.firstElementChild;
        const axis=marker(box),baseline=rect(axis).top;
        const pt=x=>10*x/size;
        const measure=limit=>{
          const end=marker(limit);
          const data=[pt(rect(limit).left-rect(sign).left),pt(rect(end).top-baseline),pt(rect(limit).width)];
          end.remove();return data;
        };
        const low=op.localName==='mover'?null:measure(op.children[1]);
        const high=op.localName==='munder'?null:measure(op.lastElementChild);
        const shape=[pt(baseline-rect(box).top),pt(rect(box).bottom-baseline)];
        axis.remove();return {size,sign:sign.textContent,shape,low,high};
      })));
    }
    return result;
  });
  for(const group of groups){
    assert.equal(group.length,rows.length);
    for(const [i,operators] of group.entries()){
      const [tex,,height,depth,...widths]=rows[i];
      assert.equal(operators.length*2,widths.length,tex);
      for(const [j,op] of operators.entries()){
        const why=JSON.stringify({tex,op,widths});
        const advance=op.sign==='∑'?10.55559:9.44447;
        const integral=op.sign==='∫';
        for(const [index,limit] of [op.low,op.high].entries()){
          const expected=widths[j*2+index];
          if(!expected){assert.equal(limit,null,why);continue}
          assert.ok(limit,why);
          const start=integral?(index?6.66667:4.72223):advance;
          const offset=integral?(index?-5.5834:3.5556):(index?-5.02786:3.00005);
          check(limit[0]-start,.035,1,why);
          check(limit[1]-offset,.035,2,why);
          check(limit[2]-expected,.055,3,why);
        }
        if(operators.length===1&&!tex.includes('\\frac')&&!tex.includes('\\left')){
          assert.ok(Math.abs(op.shape[0]-height)<.035&&Math.abs(op.shape[1]-depth)<.035,why);
        }
      }
    }
  }
  if(process.env.RILLMARK_MATH_METRICS)console.log('Operator errors (pt), formula / inset / vertical / script width',maxima);
}
