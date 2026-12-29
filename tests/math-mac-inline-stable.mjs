import {test} from './browser.mjs';
import assert from 'node:assert/strict';

// Replacing the decorated paragraph used to append it after the preview
// bar. One keystroke moved the line by the full height of that bar.
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  for(const prefix of ['','### ','> ','- [ ] ']){
    const before=prefix+'[热量](https://example.org/'+'a'.repeat(156)+') 是 \\(x';
    const after='\\)，还有 **温度**。\n\n接着记录。';
    await p.evaluate(text=>loadFile({name:'行内试写.md',text}),before+after);
    await q('#paper math').first().click();await k.press('ArrowRight');
    const position=()=>p.evaluate(async()=>{
      await document.fonts.ready;
      const sheet=active.node.querySelector('.inline-sheet'),bar=active.node.querySelector('.inline-math-tools');
      const r=sheet?.getBoundingClientRect(),t=bar?.getBoundingClientRect();
      return [r?.top,r?.bottom<=t?.top,active.field===document.activeElement];
    });
    const [y]=await position();assert.ok(Number.isFinite(y));
    const same=async()=>assert.deepEqual(await position(),[y,true,true],prefix);
    await k.type('+');await same();
    for(const key of ['Backslash','s','q']){await k.press(key);await same()}
    await q('.math-completions').waitFor();
    await k.press('Tab');await same();
    await k.type('a');await same();
    await k.press('Tab');await same();
    assert.equal(await p.evaluate(()=>serialized()),before+'+\\sqrt{a}'+after);
    await k.press('Alt+ArrowDown');await same();
    await k.press('Escape');await same();
    await k.press('Meta+z');await same();
  }
},{width:596,height:820});
console.log('The active Mac paragraph stays above the inline preview while typing, accepting templates and undoing');
