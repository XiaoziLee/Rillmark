import assert from 'node:assert/strict';
import {test} from './browser.mjs';

// Count real MathML, including the special handling of punctuation on
// continuation lines. All source offsets below are JS UTF-16 indices.
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const result=await p.evaluate(()=>{
    const samples=[
      String.raw`观测 \(\frac{1}{\sqrt{x+1}}\) 溪流👩🏽‍💻 `,
      String.raw`观测 \(x^2\) 晴天 `,
      String.raw`观测 $x^2$ 晴天 `,
      String.raw`观测$\frac{1}{\sqrt{x+1}}$，然后计算。`,
      String.raw`观测\(\frac{1}{\sqrt{x+1}}\)，然后计算。`,
      String.raw`观测 **粗体** \(x^2\) 海拔 `,
      String.raw`观测 **粗体** $x^2$ 海拔 `,
      String.raw`a \(x+\text{two words}\) hi $y^2$ `,
    ];
    return samples.map(atom=>{
      const text=atom.repeat(880);
      const plan={op:'streamRanges',text,action:'viewport',inline:true,limit:4096,first:true,last:true};
      const runs=call(plan).ranges;
      const source=call({...plan,action:''}).ranges;
      const off=call({...plan,inline:false}).ranges;
      if(JSON.stringify(source)!==JSON.stringify(off))throw Error('unexpected raw or disabled cut');
      let at=0,count=0,bold=0;
      for(const r of runs){
        if(r.start!==at||r.end<=at||r.end-at>4096)throw Error('discontinuous offsets');
        const body=text.slice(at,r.end);
        const row=streamContext(text,r,null,true);
        const html=row?.html??call({op:'render',text:body,inline:true,
          syntax:{...syntaxFeatures,fragment:true}}).map(b=>b.html).join('');
        count+=(html.match(/<math[ >]/g)??[]).length;
        bold+=(html.match(/<strong>/g)??[]).length;
        at=r.end;
      }
      return [count,bold,at===text.length,runs[0].end];
    });
  });
  result.forEach(([math,bold,whole,first],i)=>{
    assert.equal(math,i===7?1760:880,'missing math in sample '+i);
    assert.equal(bold,[5,6].includes(i)?880:0);
    assert.ok(whole);
    assert.ok(first>=384&&first<860,'first window '+i+' '+first);
  });
});
console.log('All dollar and parenthesized expressions survive long paragraph cuts, including CJK and mixed delimiters');
