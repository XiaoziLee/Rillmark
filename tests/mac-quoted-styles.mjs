import {smartTab} from './helpers/smart-tab.mjs';
import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(smartTab);
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  for(const [phrase,tag,marker] of [
    ['「晨光」','strong','**'],['(太阳)','strong','**'],['【旧】','del','~~'],['《灰度》','em','*']
  ]){
    const text='🌕题目'+marker+phrase+marker+'后面。',at=text.indexOf(phrase)+1;
    await p.evaluate(text=>loadFile({name:'手记.md',text}),text);
    const run=q('#paper '+tag);
    assert.equal(await run.textContent(),phrase);
    await run.click();
    await f.evaluate((el,at)=>el.setSelectionRange(at,at),at);
    await k.press('Meta+e');
    assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),marker+phrase+marker);
    await k.press('Meta+Backslash');
    assert.equal(await p.evaluate(()=>state.text),'🌕题目'+phrase+'后面。');
    await k.press('Meta+z');assert.equal(await p.evaluate(()=>serialized()),text);
    await f.evaluate((el,at)=>el.setSelectionRange(at,at),at);
    await k.press('Tab');
    assert.equal(await f.evaluate(el=>el.selectionStart),text.indexOf('后'));
    assert.equal(await q('.inline-sheet '+tag).textContent(),phrase);
    await k.insertText('。');assert.equal(await p.evaluate(()=>state.text),text.replace('后','。后'));
    await k.press('Meta+z');assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  }
});
console.log('Chinese quoted emphasis retains source coordinates in the reader, live view, select, clear and Tab');
