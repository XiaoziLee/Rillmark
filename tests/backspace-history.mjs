import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  const source='\ufeff# 标题\r\n\r\n[示例](https://example.invalid/)\r\n\r\n正文';
  await p.evaluate(text=>{
    loadFile({name:'退格.md',text});
    draw(state.text.length);
  },source);
  await k.insertText('草稿');
  await k.press('Backspace');
  assert.equal(await p.evaluate(()=>serialized()),source+'草');
  await k.press('Escape');
  const initial=p.url();
  const press=async selector=>{
    await q(selector).focus();
    for(const key of ['Backspace','Shift+Backspace']){
      const result=await p.evaluate(shiftKey=>{
        const e=new KeyboardEvent('keydown',{key:'Backspace',shiftKey,bubbles:true,cancelable:true});
        document.activeElement.dispatchEvent(e);
        return e.defaultPrevented;
      },key.includes('Shift'));
      assert.ok(result,selector+' '+key+' falls through to browser navigation');
      await k.press(key);
      assert.equal(p.url(),initial);
      assert.equal(await p.evaluate(()=>serialized()),source+'草');
    }
  };
  await press('#view');
  await q('#view').click();await q('#readonly-mode').click();
  await press('a[data-external]');
  await k.press('Control+f');
  await q('#find-query').fill('标题');
  await k.press('Backspace');
  assert.equal(await q('#find-query').inputValue(),'标');
  await k.press('Escape');
  assert.equal(await p.evaluate(()=>serialized()),source+'草');
  assert.ok(await p.evaluate(()=>dirty&&state.readOnly));
  console.log('Backspace in prose and search edits text; locked links and toolbar buttons cannot navigate away');
});
