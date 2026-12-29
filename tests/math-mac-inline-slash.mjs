import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  for(const [a,b] of [['\\(','\\)'],['$','$']]){
    const left='**🌔** '+a+'y'+b+'、'+a+'x',right=b+' 和 '+a+'z'+b+'。';
    await p.evaluate(text=>loadFile({name:'斜线.md',text}),left+right);
    await q('#paper math').nth(1).click();await k.press('ArrowRight');
    const check=async(s,pending=false)=>{
      assert.deepEqual(await p.evaluate(()=>{
        const sheet=active.node.querySelector('.inline-sheet');
        return [serialized(),active.field.selectionStart,active.field===document.activeElement,
          sheet?.querySelector('strong')?.textContent,[...sheet?.querySelectorAll('math')??[]].map(m=>m.textContent),
          !!sheet?.querySelector('.inline-caret'),active.node.querySelector('.inline-preview')?.textContent.includes('输入 TeX 命令')];
      }),[left+s+right,left.length+s.length,true,'🌔',['y','z'],true,pending]);
    };
    await k.press('Backslash');await check('\\',true);
    await k.press('s');await check('\\s');
    await k.press('Backspace');await check('\\',true);
    await k.press('Backspace');await check('');
    await k.type('+');await k.press('Backslash');await check('+\\',true);
    await k.type('sq');await check('+\\sq');
    await k.press('Tab');await k.type('u');await k.press('Tab');
    await check('+\\sqrt{u}');
    assert.equal(await q('.inline-preview msqrt').count(),1);
    await k.press('Escape');
    assert.equal(await q('#paper math').count(),3);
  }
  for(const text of ['价格 $20', '代码 '+String.fromCharCode(96)+'$x$'+String.fromCharCode(96),'金额 \\$3']){
    await p.evaluate(text=>{loadFile({name:'正文.md',text});draw(text.length)},text);
    await k.press('Backslash');
    assert.equal(await q('.inline-math-tools').count(),0);
    assert.equal(await p.evaluate(()=>serialized()),text+'\\');
  }
},{width:520,height:540});
console.log('Typing or erasing to a command slash preserves only previously recognized Mac inline equations');
