import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  for(const src of ['> <https://example.org>','> 🌜 2 >']){
    await p.evaluate(text=>{loadFile({text,name:'符号.md'});draw(text.length)},src);
    await k.press('Shift+Enter');await k.press('Enter');
    assert.equal(await p.evaluate(()=>serialized()),src+'\n\n');
    await k.press('Meta+z');assert.equal(await f.inputValue(),src+'\n> ');
    await k.press('Meta+z');assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[src,false]);
    await k.press('Meta+Shift+z');await k.press('Backspace');
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[src,false]);
  }
  for(const separator of ['\n>\n> ','\n> ']){
    const text='> 甲🌜'+separator+'乙\n> 丙',at=text.indexOf('乙');
    await p.evaluate(({text,at})=>{loadFile({text,name:'合并.md'});draw(at)},{text,at});
    await k.press('Backspace');
    assert.equal(await f.inputValue(),'> 甲🌜乙\n> 丙');
    assert.equal(await f.evaluate(el=>el.selectionStart),5);
    assert.equal(await q('.mac-structured blockquote').textContent(),'甲🌜乙丙');
    await k.press('Meta+z');
    assert.deepEqual(await p.evaluate(()=>[serialized(),active.field.selectionStart,dirty]),[text,at,false]);
    await k.press('Meta+Shift+z');await k.insertText('和');
    assert.equal(await f.inputValue(),'> 甲🌜和乙\n> 丙');
  }
});
console.log('Mac quote Backspace joins at paragraph and soft breaks, retaining the quote and reversible caret');
