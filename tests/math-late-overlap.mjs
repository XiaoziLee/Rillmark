import {test} from './browser.mjs';
import assert from 'node:assert/strict';

const text=[...['mathclap','mathllap','mathrlap'].map(name=>'$$X\\'+name+'{abcd}Y$$'),
  '$$\\sum_{\\mathclap{1\\le i \\le n}} x_i$$','Inline \\(a\\mathclap{bc}d\\) text.'].join('\n\n');

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.emulateMedia({reducedMotion:'reduce'});
  await p.reload();await q('body[data-ready]').waitFor();
  const result=await p.evaluate(async text=>{
    // Keep the embedded face out of the first layout until the existing
    // style animation finishes. Simulate a late font without a network.
    let face;
    for(const sheet of document.styleSheets){
      const i=Array.from(sheet.cssRules).findIndex(rule=>
        rule.type===CSSRule.FONT_FACE_RULE&&rule.cssText.includes('Latin Modern Math'));
      if(i<0)continue;
      face=sheet.cssRules[i].cssText;sheet.deleteRule(i);break;
    }
    if(!face)throw Error('missing editor math font');
    const paint=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))));
    const measure=async()=>{
      await paint();
      await Promise.all(document.getAnimations().filter(a=>a.animationName==='rm-overlap-bounds').map(a=>a.finished));
      await paint();
      return Array.from(paper.querySelectorAll('mpadded[width="0"]'),row=>{
        const frame=row.getBoundingClientRect(),body=row.firstElementChild.getBoundingClientRect();
        const fraction=row.classList.contains('rm-mathclap')?.5:row.classList.contains('rm-mathllap')?1:0;
        return {advance:frame.width,width:body.width,error:Math.abs(frame.left-body.left-body.width*fraction)};
      });
    };
    rillNative({type:'opened',documentId:39,name:'Overlaps.md',text});
    const fallback=await measure();
    const style=document.createElement('style');style.textContent=face;document.head.append(style);
    await document.fonts.load('18px "Latin Modern Math"');
    await document.fonts.ready;
    const loaded=await measure();
    macSurface.run('mac-zoom-in');
    const larger=await measure();
    macSurface.run('mac-zoom-reset');
    const restored=await measure();
    return {fallback,loaded,larger,restored,text:serialized(),dirty};
  },text);
  assert.equal(result.text,text);assert.equal(result.dirty,false);
  for(const state of ['fallback','loaded','larger','restored']){
    const rows=result[state];assert.equal(rows.length,5,state);
    for(const row of rows){
      assert.ok(row.width>5&&row.advance<.1&&row.error<.6,state+' '+JSON.stringify(row));
    }
  }
  assert.ok(result.larger[0].width>result.loaded[0].width+1);
  assert.deepEqual(result.loaded,result.restored);
});
console.log('Late math fonts and document zoom keep inline, display and sum limits aligned at zero advance');
