import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const raw=()=>p.evaluate(()=>[serialized(),dirty]);
  const selection=()=>f.evaluate(el=>[el.value.slice(el.selectionStart,el.selectionEnd),el.selectionDirection,
    document.activeElement===el]);
  const open=(text,at)=>p.evaluate(({text,at})=>{loadFile({name:'选中.md',text});draw(at)},{text,at});
  const highlight=q('.inline-sheet .mac-text-selection');
  for(const [prefix,tag] of [['',''],['### ','h3'],['> ','blockquote'],['- [x] ','li']]){
    const text=prefix+'观察 **original gray** 和 *after*，保留 `pixel`。',at=text.indexOf('original');
    await open(text,at+8);
    const sheet=q('.inline-sheet');
    const height=(await sheet.boundingBox()).height;
    for(let i=0;i<8;i++)await k.press('Shift+ArrowLeft');
    await highlight.waitFor();
    assert.deepEqual(await selection(),['original','backward',true]);
    assert.equal(await highlight.textContent(),'original');
    assert.deepEqual(await q('.inline-sheet .inline-mark').allTextContents(),['**','**']);
    assert.equal(await sheet.locator('strong').textContent(),'original gray');
    assert.equal(await sheet.locator('em').textContent(),'after');
    assert.equal(await sheet.locator('code').textContent(),'pixel');
    if(tag)assert.equal(await sheet.locator(tag).count(),1);
    assert.ok(Math.abs(height-(await sheet.boundingBox()).height)<1);
    assert.deepEqual(await raw(),[text,false]);
    await k.insertText('初始');assert.deepEqual(await raw(),[text.replace('original','初始'),true]);
    await k.press('Meta+z');await highlight.waitFor();
    assert.deepEqual(await selection(),['original','backward',true]);
    await k.press('ArrowRight');await highlight.waitFor({state:'hidden'});
    assert.equal(await f.evaluate(el=>el.selectionStart),at+8);
    await k.press('Meta+/');assert.equal(await q('.inline-sheet').count(),0);
    assert.deepEqual(await raw(),[text,false]);
  }
  const quote='> 甲🌜乙\n>\n> 丙丁';
  await open(quote,2);
  await f.evaluate(el=>el.setSelectionRange(3,el.value.length,'forward'));
  await p.waitForFunction(()=>document.querySelectorAll('.mac-text-selection').length>=2);
  assert.equal((await highlight.allTextContents()).join(''),'🌜乙丙丁');
  assert.equal(await q('.mac-structured blockquote').count(),1);
  await k.press('Backspace');assert.deepEqual(await raw(),['> 甲',true]);
  await k.press('Meta+z');assert.deepEqual(await raw(),[quote,false]);
  // A selection deliberately restored inside a hidden prefix must expose it.
  await f.evaluate(el=>el.setSelectionRange(0,1));
  await q('.inline-sheet').waitFor({state:'hidden'});
  assert.equal((await selection())[0],'>');
});
console.log('Mac native selection, replacement, undo and partial marker edits preserve local typography and source coordinates');
