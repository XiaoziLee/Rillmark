import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const first='> 选定一个位置，接着测量',last='从这里继续。';
  for(const before of ['','### ','> ','- [ ] ']){
    const row=before+'绳长是 \\(L\\) 米。';
    const text=[first,row,last].join('\n\n');
    const enter=async()=>{
      await p.evaluate(text=>loadFile({name:'绳长.md',text}),text);
      await q('#paper math').click();
      assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'L');
    };
    await enter();await k.press('ArrowUp');
    assert.equal(await f.inputValue(),first);
    const at=await f.evaluate(el=>el.selectionStart);
    assert.ok(at>=2&&at<=first.length);
    await k.insertText('Ω');
    assert.equal(await p.evaluate(()=>serialized()),text.slice(0,at)+'Ω'+text.slice(at));
    await k.press('Meta+z');
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
    await enter();await k.press('ArrowDown');
    assert.equal(await f.inputValue(),last);
    await k.insertText('Ω');
    assert.equal(await p.evaluate(()=>serialized()),text.replace(last,'Ω'+last));
  }
  const raw='\\(x+\\sqrt{2}\\)';
  await p.evaluate(text=>loadFile({name:'选择.md',text}),[first,raw,last].join('\n\n'));
  await q('#paper math').click();
  await k.press('Shift+ArrowUp');
  assert.equal(await f.inputValue(),raw);
  await f.evaluate(el=>el.setSelectionRange(2,3));
  await k.press('ArrowDown');
  assert.equal(await f.inputValue(),raw);
},{width:830,height:570});
console.log('Mac Up and Down leave a fully selected inline formula for the adjacent line while respecting partial selections');
