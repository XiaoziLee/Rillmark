import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const term='x+'.repeat(35);
  const pane=q('.mac-tex-float .inline-preview');
  const token=pane.locator('.mac-tex-unknown');
  const check=()=>p.waitForFunction(()=>{
    const word=paper.querySelector('.mac-tex-unknown'),area=word?.closest('.inline-preview');
    if(!area||!area.scrollLeft)return false;
    const r=area.getBoundingClientRect(),t=word.getBoundingClientRect();
    return t.left>=r.left&&t.right<=r.right+1&&getComputedStyle(area).visibility==='visible'&&
      !scrollPane.scrollLeft&&document.activeElement===active.field;
  });
  for(const suffix of ['','+'+term+'z']){
    const left='See $'+term+'1',right=suffix+'$ here.\n\n'+'Next.\n\n'.repeat(18);
    await p.evaluate(({left,right})=>{
      loadFile({name:'Long.md',text:left+right});draw(left.length);
    },{left,right});
    await k.type('+\\sq');
    await q('.math-completions').waitFor();
    const y=await p.evaluate(()=>scrollPane.scrollTop);
    await k.press('Escape');await check();
    assert.equal(await p.evaluate(()=>scrollPane.scrollTop),y);
    await p.mouse.move(1,1);
    await pane.evaluate(el=>el.scrollLeft=33);
    const bar=await pane.boundingBox();
    await p.mouse.move(bar.x+22,bar.y+10);
    await p.evaluate(async()=>{
      scrollPane.dispatchEvent(new Event('scroll'));
      for(let i=0;i<3;i++)await new Promise(r=>requestAnimationFrame(r));
    });
    assert.equal(await pane.evaluate(el=>el.scrollLeft),33);
    await p.setViewportSize({width:suffix?510:375,height:620});
    await check();
    await token.click();
    assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'\\sq');
    await k.insertText('\\sqrt{b}');
    assert.equal(await p.evaluate(()=>serialized()),left+'+\\sqrt{b}'+right);
    assert.equal(await pane.locator('msqrt').count(),1);
    await k.press('Meta+z');await check();
    assert.equal(await p.evaluate(()=>serialized()),left+'+\\sq'+right);
  }
},{width:510,height:620});
