import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const type=async(body)=>{
    const text='A $'+body+'$ after.\n\nNext.';
    await p.evaluate(text=>loadFile({name:'Draft.md',text}),text);
    await q('#paper math').first().click();await k.press('ArrowRight');
    await k.type('+\\sq');
    await q('.math-option[aria-selected=true]').waitFor();
    return text.replace('$ after','+\\sq$ after');
  };
  const settle=()=>p.evaluate(async()=>{
    await document.fonts.ready;
    for(let i=0;i<3;i++)await new Promise(r=>requestAnimationFrame(r));
  });
  const text=await type('x+\\frac{1}{2}');
  const live=q('.mac-tex-docked .mac-tex-unknown');
  assert.equal(await live.textContent(),'\\sq');
  assert.equal(await q('.inline-preview mfrac').count(),1);
  assert.equal(await q('.math-option[aria-selected=true] msqrt').count(),1);
  assert.equal(await p.evaluate(()=>serialized()),text);
  await live.click();
  assert.equal(await q('.mac-inline-picker').count(),0);
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'\\sq');
  await k.insertText('y');
  assert.equal(await p.evaluate(()=>serialized()),text.replace('\\sq','y'));
  // The preview must not obscure a completion in a shallow window.
  await type('x');
  await p.setViewportSize({width:500,height:192});await settle();
  assert.equal(await q('.mac-tex-docked').count(),0);
  assert.ok(await q('.math-option[aria-selected=true]').isVisible());
  await p.setViewportSize({width:510,height:600});await settle();
  await live.waitFor();await k.press('Tab');
  assert.equal(await q('.mac-tex-joined,.mac-tex-docked').count(),0);
  assert.equal(await q('.inline-preview msqrt').count(),1);
  const wide=await type('x+'.repeat(20)+'1');
  await settle();
  assert.equal(await q('.mac-tex-docked').count(),0);
  assert.equal(await q('.mac-tex-float').isVisible(),false);
  await k.press('Escape');
  assert.equal(await q('.mac-tex-float').isVisible(),true);
  assert.equal(await p.evaluate(()=>serialized()),wide);
  assert.ok(await p.evaluate(()=>scrollPane.scrollWidth<=scrollPane.clientWidth+1));
},{width:570,height:580});
