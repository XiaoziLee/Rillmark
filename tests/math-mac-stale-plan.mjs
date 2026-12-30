import assert from 'node:assert/strict';
import {test} from './browser.mjs';

// Replaying an edit can bind an equal-length window whose old run seams
// fall between the two UTF-16 units of a new emoji. No request may slice
// the new text using the preceding window's plan.
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const tex=String.raw`\frac{3}{4}`;
  const body='前文 $'+tex+'$ 结束\n\n日出🌅 后文 $x$。\n\n';
  const text=body.padEnd(65536-Buffer.byteLength(body)+body.length,'a');
  await p.evaluate(text=>rillNative({type:'opened',name:'Sea.md',documentId:9,
    large:true,page:0,offset:0,next:PAGE,size:64*PAGE,text}),text);
  await q('mfrac').first().waitFor();
  const result=await p.evaluate(()=>{
    draw(0);
    const span=active,source=span.field.value,valid=mathWindow;
    const cut=state.text.indexOf('🌅')+1;
    const runs=[{start:0,end:cut},{start:cut,end:state.text.length}];
    const stale={...valid,text:state.text.replace('🌅','日光'),runs,store:flow.store};
    const sameLength={...stale,text:state.text};
    const owner=flow.ownsRanges?.(valid);
    try{
      mathWindow=stale;
      const rows=inlineRanges(span,source);
      mathWindow=sameLength;
      const late=liveMathWindow(sameLength);
      const display=streamPreview('paragraph');
      return [owner,rows.map(row=>source.slice(row.start,row.end)),late,!!display];
    }finally{mathWindow=valid}
  });
  assert.deepEqual(result,[true,[tex],false,false]);
  await k.insertText('🌊');
  await k.press('Meta+z');
  await p.waitForFunction(()=>!dirty&&!flow.reading);
  assert.ok(await p.evaluate(text=>state.text===text&&!pageEdits.size,text));
});
console.log('A stale same-length equation plan cannot split an emoji after rebinding a Mac page');
