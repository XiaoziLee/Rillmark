import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=text=>p.evaluate(text=>{
    loadFile({name:'Creek.md',text});draw(text.length);
  },text);
  const check=async(text,changed=true)=>assert.deepEqual(await f.evaluate(el=>[
    serialized(),active.start+el.selectionStart,active.start+el.selectionEnd,
    document.activeElement===el,dirty
  ]),[text,text.length,text.length,true,changed]);
  for(const [input,next,width,prefix=''] of [
    ['- Parent\n  - Child🌙','  - ',4],
    ['- [x] Parent\n  - [x] Child🌱','  - [ ] ',4],
    ['- * Brook','  * ',4],
    ['10. Parent\n\n    9. Child','    10. ',7],
    ['- Parent\n  - Child\n    - Leaf','    - ',6],
    ['> - 父\n>   - 子🌙','  - ',4,'> '],
    ['> > - 父\n> >   - 子🌙','  - ',4,'> > ']
  ]){
    await open(input);await k.press('Enter');
    const first=input+'\n'+prefix+next;
    await check(first);await k.press('Backspace');
    const second=input+'\n'+prefix.trimEnd()+'\n'+prefix+' '.repeat(width);
    await check(second);
    assert.equal(await q('li li > .mac-list-follow .inline-caret').count(),1);
    await k.press('Meta+z');await check(first);
    await k.press('Meta+Shift+z');await check(second);
    await k.press('Backspace');await check(input,false);
    await k.press('Meta+z');await check(second);
    await k.insertText('续写');await check(second+'续写');
    assert.equal(await q('li li > .mac-list-follow').textContent(),'续写');
    await k.press('Escape');
    assert.equal(await q('li li > p').filter({hasText:'续写'}).count(),1);
  }
});
console.log('Mac Backspace on a fresh child keeps prose with the preceding child and restores its exact indentation on redo');
