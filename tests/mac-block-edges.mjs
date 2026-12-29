import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const points=()=>f.evaluate(el=>[el.selectionStart,el.selectionEnd,el===document.activeElement]);
  const check=async n=>assert.deepEqual(await points(),[n,n,true]);
  const open=(text,at)=>p.evaluate(({text,at})=>{loadFile({name:'左右.md',text});draw(at)},{text,at});
  for(const prefix of ['### ','> ','- ','10. ','- [x] ']){
    const source='正文\n\n'+prefix+'光与影';
    await open(source,2);await k.press('ArrowRight');await check(prefix.length);
    await k.press('ArrowLeft');await check(2);assert.equal(await f.inputValue(),'正文');
    await k.press('ArrowRight');await k.insertText('🌟');
    assert.equal(await p.evaluate(()=>serialized()),source.replace('光','🌟光'));
    await k.press('Meta+z');await check(prefix.length);
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[source,false]);
  }
  const quote='> 甲\n>\n> 乙\n> 丙';
  await open(quote,3);await k.press('ArrowRight');await check(quote.indexOf('乙'));
  await k.press('ArrowLeft');await check(3);
  for(const text of [quote,'- 甲\n- 乙\n- [ ] 丙']){
    await open(text,text.length);await k.press('Meta+ArrowLeft');await check(text.indexOf('丙'));
    await k.insertText('新');assert.equal(await f.inputValue(),text.replace('丙','新丙'));
    await k.press('Meta+z');assert.equal(await f.inputValue(),text);
  }
  const long='正文\n\n### 标题\n\n'+'段落正文。\n\n'.repeat(3200);
  await open(long,2);assert.ok(await p.evaluate(()=>state.dense));
  await k.press('ArrowRight');await check(4);await k.insertText('长稿');
  assert.equal(await p.evaluate(()=>serialized()),long.replace('标题','长稿标题'));
  await k.press('Meta+z');assert.equal(await p.evaluate(()=>serialized()),long);
  await open('### 文字',4);
  await k.press('Meta+/');await k.press('ArrowLeft');await check(3);
  assert.equal(await q('.inline-sheet').count(),0);
});
console.log('Mac horizontal transitions land in visible text, skip quote spacers, preserve markers and undo in virtual documents');
