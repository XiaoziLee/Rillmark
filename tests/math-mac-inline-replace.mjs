import assert from 'node:assert/strict';
import {test} from './browser.mjs';

// The first slash temporarily escapes the closer. The native input, not
// the drawn projection, owns replacement and the undo selection.
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  for(const [a,b] of [['$','$'],['\\(','\\)']]){
    for(const keep of ['','x+']){
      const prefix='🌙 **潮汐** '+a+'x'+b+' 与 '+a;
      const left=prefix+keep,right=b+'、'+a+'z'+b+'。';
      const original=left+'a^2'+right;
      await p.evaluate(text=>loadFile({name:'Tide.md',text}),original);
      await q('#paper math').nth(1).click();
      if(keep){
        await k.press('ArrowRight');
        for(let n=0;n<3;n++)await k.press('Shift+ArrowLeft');
      }
      const selection=()=>f.evaluate(el=>[el.selectionStart,el.selectionEnd,el===document.activeElement]);
      assert.deepEqual(await selection(),[left.length,left.length+3,true]);
      await k.press('Backslash');
      const check=async()=>assert.deepEqual(await p.evaluate(()=>{
        const sheet=active.node.querySelector('.inline-sheet');
        return [serialized(),active.field.selectionStart,active.field.selectionEnd,
          sheet?.querySelector('strong')?.textContent,
          sheet?.querySelector('.mac-inline-tex')?.textContent,
          [...sheet?.querySelectorAll('math')??[]].map(m=>m.textContent),
          !!sheet?.querySelector('.inline-caret'),active.inlineEquation?.commandStart];
      }),[left+'\\'+right,left.length+1,left.length+1,'潮汐',keep+'\\',['x','z'],true,true]);
      await check();
      await k.press('Meta+z');
      assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[original,false]);
      assert.deepEqual(await selection(),[left.length,left.length+3,true]);
      await k.press('Backslash');await check();
      await k.type('sq');await q('.math-option[aria-selected=true]').waitFor();
      await k.press('Tab');await k.type('n');await k.press('Tab');
      assert.equal(await p.evaluate(()=>serialized()),left+'\\sqrt{n}'+right);
      assert.equal(await q('.mac-tex-float msqrt').count(),1);
      await k.press('Escape');
      assert.equal(await q('#paper math').count(),3);
    }
  }
});
console.log('Replacing a selected Mac TeX body or suffix with a command preserves its neighbors and undo selection');
