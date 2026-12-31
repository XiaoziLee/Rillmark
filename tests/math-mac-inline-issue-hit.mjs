import assert from 'node:assert/strict';
import {test} from './browser.mjs';

// A synthetic click without a hover can finish before the tool row
// expands. Aim once, wait for layout, then press and release in place.
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const settle=()=>p.evaluate(async()=>{
    await document.fonts.ready;
    for(let j=0;j<3;j++)await new Promise(done=>requestAnimationFrame(done));
  });
  const word=q('.mac-tex-float .mac-tex-unknown');
  for(const [width,lead,a,b] of [[830,'🌙 **夜空** ','$','$'],[830,'A ','\\(','\\)'],[375,'B ','$','$']]){
    await p.setViewportSize({width,height:590});
    const left=lead+a+'x+\\frac{1}{2}',right=b+'，还有 '+a+'y'+b+'。\n\n下一段。';
    await p.evaluate(text=>loadFile({name:'Moon.md',text}),left+right);
    await q('#paper math').first().click();await k.press('ArrowRight');
    await k.type('+\\sq');await q('.math-option[aria-selected=true]').waitFor();
    await k.press('Escape');await word.waitFor();await p.mouse.move(1,1);await settle();
    const before=await word.boundingBox(),x=before.x+before.width/2,y=before.y+before.height/2;
    await p.mouse.move(x,y);await settle();
    const after=await word.boundingBox();
    assert.ok(Math.abs(before.x-after.x)<1&&Math.abs(before.y-after.y)<1,JSON.stringify({before,after}));
    await p.mouse.down();await settle();await p.mouse.up();
    assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'\\sq');
    assert.equal(await q('.mac-inline-picker').count(),0);
    await k.insertText('\\sqrt{a}');
    assert.equal(await p.evaluate(()=>serialized()),left+'+\\sqrt{a}'+right);
    assert.equal(await q('.mac-tex-float msqrt').count(),1);
    await k.press('Meta+z');assert.equal(await p.evaluate(()=>serialized()),left+'+\\sq'+right);
    await k.press('Meta+Shift+z');assert.equal(await p.evaluate(()=>serialized()),left+'+\\sqrt{a}'+right);
  }
});
console.log('Hovering a Mac inline TeX diagnostic keeps the command under the pointer through mouseup and repair');
