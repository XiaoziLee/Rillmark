import {test} from './browser.mjs';
import {geckoInk} from './support/math-ink.mjs';
import assert from 'node:assert/strict';

// TeX Live 2026, article 10pt + amsmath. For the shortest sign, empty
// space above the overbar equals one rule thickness. DVItype for text
// sqrt{x} puts the rule 472040 scaled points above the baseline, with
// height 26213. The visible top is (472040+26213)/65536 = 7.6027pt.
// Lowering the bar by .97222pt accommodates half of y's depth.
const widths=[
  ["\\sqrt{x}",14.04863],
  ["\\sqrt{y}",13.59496],
  ["\\sqrt{p}",13.36461],
  ["\\sqrt{g}",13.46182],
  ["\\sqrt{q}",13.15627],
  ["\\sqrt{z}",13.42366],
  ["\\sqrt{a}",13.61925],
  ["\\sqrt{u}",14.05794],
  ["\\sqrt{m}",17.1135],
  ["\\sqrt{w}",15.76161],
  ["\\sqrt{\\alpha}",14.7674],
  ["\\sqrt{\\pi}",14.39241],
  ["\\sqrt{\\sigma}",14.40627]
];
const samples=widths.flatMap(([tex,width])=>['$$','$'].map(delim=>{
  const above=(delim.length===1 ? 8.00272 : 8.49092)-(/[{][ygpq][}]/.test(tex) ? .97222 : 0);
  return {source:delim+tex+delim,width,above,below:10.39996-above};
}));
const source=samples.map(r=>r.source).join('\n\n');
await test(async(p,k,f,q)=>{
  await p.evaluate(text=>{state.inline=true;loadFile({name:'根号笔画.md',text})},source);
  for(const px of [16,16.96,19.08,21.6,24,25.44,36,48]){
    const boxes=await q('#paper math').evaluateAll(async(ms,px)=>{
      const box=n=>n.getBoundingClientRect();
      for(const m of ms){
        m.style.cssText='display:inline;display:inline math;font-size:'+px+'px;padding:0;overflow:visible';
        m.append(document.createElementNS(m.namespaceURI,'mspace'));
      }
      box(ms[0]);await document.fonts.ready;
      return ms.map(m=>{
        const y=box(m.lastElementChild).top,b=box(m);
        m.lastElementChild.remove();
        const root=m.querySelector('msqrt'),letter=root.firstElementChild;
        const translate=n=>{
          const t=getComputedStyle(n).transform;
          return t==='none'?0:new DOMMatrix(t).m42;
        };
        return {width:b.width*10/px,above:(y-b.top)*10/px,below:(b.bottom-y)*10/px,
          letterShift:translate(root)+translate(letter)};
      });
    },px);
    const ink=await geckoInk(q('#paper'),px);
    assert.equal(boxes.length,samples.length);
    for(const [i,ref] of samples.entries()){
      const b=boxes[i],stroke=ink[i];
      const msg=JSON.stringify({px,ref,b,stroke});
      assert.ok(Math.abs(b.width-ref.width)<.4,msg);
      assert.ok(Math.abs(b.letterShift)<.01,msg);
      if(stroke){
        // Gecko returns the font line for the outer box. Test the actual
        // stroke, allowing a rounded pixel on the bar and 1.4px at the
        // lower cutoff, plus the sampling error of a scaled screenshot.
        assert.ok(Math.abs(stroke.above+.4-ref.above)<.31+10/px,msg);
        assert.ok(Math.abs(stroke.below-ref.below)<.16+14/px,msg);
      }else{
        assert.ok(Math.abs(b.above-ref.above)<.2&&Math.abs(b.below-ref.below)<.2,msg);
      }
    }
  }
  assert.deepEqual(await p.evaluate(()=>[state.text,dirty]),[source,false]);
});
console.log('Direct square roots retain short signs, letter baselines and separate text/display bar positions');
