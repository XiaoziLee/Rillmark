import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const range=()=>f.evaluate(el=>[el.value.slice(el.selectionStart,el.selectionEnd),el===document.activeElement]);
  for(const [prefix,scope] of [['','p'],['### ','h3'],['> ','blockquote'],['- [ ] ','li']]){
    const text=prefix+'观察 **original gray** 和 *after*，保留 `pixel`。';
    await p.evaluate(text=>loadFile({text,name:'双击.md'}),text);
    const box=await q('#paper '+scope+' strong').boundingBox();
    await p.mouse.dblclick(box.x+12,box.y+box.height/2);
    assert.deepEqual(await range(),['original',true]);
    assert.equal(await q('.inline-sheet strong .mac-text-selection').textContent(),'original');
    assert.equal(await q('.inline-sheet em').textContent(),'after');
    assert.equal(await q('.inline-sheet code').textContent(),'pixel');
    await k.insertText('初始');assert.equal(await f.inputValue(),text.replace('original','初始'));
    await k.press('Meta+z');assert.deepEqual(await range(),['original',true]);
    await q('.inline-sheet em').dblclick();assert.deepEqual(await range(),['after',true]);
    await q('.inline-sheet code').dblclick();assert.deepEqual(await range(),['pixel',true]);
    const pos=await q('.inline-sheet strong').boundingBox();
    await p.mouse.click(pos.x+23,pos.y+pos.height/2,{clickCount:3});
    assert.deepEqual(await range(),[text.slice(prefix.length),true]);
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  }
  const text='> 第一段\n>\n> **编辑器** 与 🌙';
  await p.evaluate(text=>loadFile({text,name:'中文.md'}),text);
  await q('blockquote strong').dblclick();
  const [word]=await range();
  assert.ok(word.length>0&&'编辑器'.includes(word),word);
  await q('.mac-quote-line').last().click({clickCount:3});
  assert.deepEqual(await range(),['**编辑器** 与 🌙',true]);
});
console.log('Mac double clicks use the word under the first press, triple clicks select just the visible row');
