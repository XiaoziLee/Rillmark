import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const report=await p.evaluate(benchmark=>{
    const original=inlineRanges;
    let calls=0;
    inlineRanges=(...args)=>{calls++;return original(...args)};
    const output=[];
    try{
      for(const s of ['\\(\\frac{1}{2}\\) ','$\\beta_i^2$ &amp; \\*潮\\* [day](a.md) ',':smile: &#x1F30A; \\# [A](a.md) a.md $x$ ']){
        const text=s.repeat(110)+'尾声';
        loadFile({name:'Long.md',text});
        const b=blocks.find(b=>b.kind==='paragraph'),node=b.node.querySelector('p').lastChild;
        const local=node.data.indexOf('尾');
        const times=[],offsets=[];
        for(let i=0;i<(benchmark?18:2);i++){
          calls=0;
          const t=performance.now();
          const at=sourceOffset(b,node,local);
          if(i>=3)times.push(performance.now()-t);
          offsets.push([at,calls]);
        }
        const map=emojiProjection(text,b);
        // Independently walk the original spellings, including equal
        // adjacent glyphs and the two halves of a visible emoji.
        const errors=[];
        let left=0,display=0;
        for(const hit of text.matchAll(/:smile:|&#x1F30A;|&amp;|\\[*#]/g)){
          const from=hit.index,to=from+hit[0].length,len=[':smile:','&#x1F30A;'].includes(hit[0])?2:1;
          display+=from-left;
          for(let i=from;i<=to;i++){
            const next=display+((i-from)*2<to-from?0:len);
            if(map.display(i)!==next)errors.push([i,next]);
          }
          for(let i=0;i<=len;i++){
            if(map.source(display+i)!==(i*2<len?from:to))errors.push([display+i,from,to]);
          }
          left=to;display+=len;
        }
        // A subsequent hit must see stale MathML and decline to edit it.
        b.node.querySelector('math').firstChild.textContent='changed';
        calls=0;
        const invalid=sourceOffset(b,node,local);
        output.push({len:text.length,offsets,errors:errors.slice(0,4),invalid,calls,times});
      }
    }finally{inlineRanges=original}
    return output;
  },process.env.RILLMARK_PROSE_TIMINGS==='1');
  for(const {len,offsets,errors,invalid,calls,times} of report){
    for(const r of offsets)assert.deepEqual(r,[len-2,1]);
    assert.deepEqual(errors,[]);
    assert.equal(invalid,null);assert.equal(calls,1);
    if(times.length)console.log(len,times);
  }
});
console.log('One formula lookup per Mac prose hit, with exact glyph boundaries and fresh checks on the next hit');
