import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:s=>sent.push(JSON.parse(s))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  for(const [a,b] of [['$','$'],['\\(','\\)']]){
    const left='🌙 **水位** '+a+'x'+b+' 与 '+a,right=b+'，再读 '+a+'z'+b+'。';
    const before=left+'a^2'+right;
    const open=(text,at)=>p.evaluate(({text,at})=>{
      loadFile({name:'River.md',text});if(at!=null)draw(at);
    },{text,at});
    const verify=async body=>{
      assert.deepEqual(await p.evaluate(()=>{
        const sheet=active.node.querySelector('.inline-sheet');
        return [serialized(),active.field.selectionStart,active.field.selectionEnd,
          document.activeElement===active.field,!!sheet?.querySelector('.inline-caret'),
          active.node.querySelector('.mac-tex-float .inline-preview')?.textContent,
          sheet?.querySelector('strong')?.textContent,
          [...sheet?.querySelectorAll('math')??[]].map(m=>m.textContent)];
      }),[left+body+right,left.length+body.length,left.length+body.length,true,true,
        body?'输入 TeX 命令…':'输入公式…','水位',['x','z']]);
    };
    await open(before);await q('#paper math').nth(1).click();
    await k.press('Backspace');await verify('');
    await k.press('Meta+z');
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[before,false]);
    assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'a^2');
    await k.press('Delete');await verify('');
    await k.press('Backslash');await verify('\\');
    await k.press('Backspace');await verify('');
    await k.type('\\sq');await q('.math-option[aria-selected=true]').waitFor();
    await k.press('Tab');await k.type('n');await k.press('Tab');
    const final=left+'\\sqrt{n}'+right;
    assert.equal(await p.evaluate(()=>serialized()),final);
    await k.press('Escape');
    await q('#paper math').nth(2).click();
    assert.equal(await f.evaluate(el=>el.selectionStart),final.lastIndexOf('z'));
    // Identical text on a new open has no transient editing state.
    await open(left+right,left.length);
    assert.equal(await q('.mac-tex-float').count(),0);
    assert.equal(await p.evaluate(()=>serialized()),left+right);
  }
});
console.log('Clearing a Mac equation retains both delimiters and neighbours only in the active edit, even when retyping a command');
