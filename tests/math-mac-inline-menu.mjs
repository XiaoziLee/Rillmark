import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=async(prefix,around='')=>{
    const left=around+prefix+'[热量](./'+'a'.repeat(180)+'.md) 是 \\(x';
    const after='\\)，还有 **温度**。\n\n'+(around||'接着记录。');
    await p.evaluate(text=>loadFile({name:'测量.md',text}),left+after);
    await q('#paper math').first().click();await k.press('ArrowRight');
    await k.type('+\\s');
    return {left,after};
  };
  const fits=async(up=false)=>{
    const metrics=await p.evaluate(async()=>{
      await document.fonts.ready;
      for(let i=0;i<3;i++)await new Promise(r=>requestAnimationFrame(r));
      const list=active.node.querySelector('.mac-inline-picker');
      const frame=scrollPane.getBoundingClientRect(),box=active.node.getBoundingClientRect();
      const r=list.getBoundingClientRect(),caret=projectedCaretBox(active.field);
      const x=Math.max(box.left,Math.min(caret.left,box.right-r.width));
      const bar=active.node.querySelector('.mac-tex-float'),header=bar.getBoundingClientRect();
      const joined=header.bottom<caret.top?Math.abs(header.top-r.bottom):Math.abs(header.bottom-r.top);
      return [Math.abs(r.left-x)<1,r.left>=frame.left&&r.right<=frame.right+1,
        r.top>=frame.top-1&&r.bottom<=frame.bottom+1,r.top>caret.bottom,r.bottom<caret.top,
        active.field.getAttribute('aria-controls'),active.field===document.activeElement,
        getComputedStyle(bar).visibility,joined<1,Math.abs(header.width-r.width)<1,
        header.bottom<caret.top||header.top>caret.bottom,!!bar.querySelector('.mac-tex-unknown')];
    });
    assert.deepEqual(metrics,[true,true,true,!up,up,'math-options',true,'visible',true,true,true,true]);
  };
  for(const prefix of ['','### ','> ','- [ ] ','这是一个会自动折行的段落，第一行在后面接着写，还有 ']){
    await p.setViewportSize({width:650,height:460});
    const {left,after}=await open(prefix);
    await fits();
    assert.equal(await q('.math-option[aria-selected=true] msqrt').count(),1);
    await p.setViewportSize({width:355,height:420});await fits();
    await k.type('q');await fits();
    await q('.math-option msqrt').click();
    assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'x');
    await k.type('u');await k.press('Tab');
    assert.equal(await p.evaluate(()=>serialized()),left+'+\\sqrt{u}'+after);
    assert.equal(await q('.mac-inline-picker').count(),0);
    await k.press('Alt+ArrowDown');
    assert.equal(await q('.math-templates.mac-inline-picker').count(),1);
    await k.press('Escape');
    assert.equal(await f.getAttribute('aria-controls'),null);
    assert.equal(await q('.mac-tex-float').isVisible(),true);
  }
  const {left,after}=await open('','周围的文字。\n\n'.repeat(12));
  const pin=y=>p.evaluate(y=>{scrollPane.scrollTop+=projectedCaretBox(active.field).top-y},y);
  await pin(320);await fits(true);
  await k.press('ArrowUp');
  assert.equal(await f.getAttribute('aria-activedescendant'),'math-option-7');
  await pin(35);await fits();
  await k.press('Escape');
  assert.equal(await p.evaluate(()=>serialized()),left+'+\\s'+after);
  assert.equal(await q('.mac-inline-picker').count(),0);
  assert.equal(await q('.mac-tex-float').isVisible(),true);
  await k.press('Escape');
  assert.equal(await q('.mac-tex-float').count(),0);
},{width:650,height:460});
console.log('Inline Mac TeX suggestions follow the visible caret past hidden URLs, wrap, resize and scrolling, with math examples and keyboard focus');
