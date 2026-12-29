import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const source='\ufeff# 草稿\r\n\r\n- [ ] 切换窗口\r\n\r\n[外部链接](https://example.invalid/文)\n\n正文';
  const contacts=[];
  p.on('request',r=>{if(/^https?:/.test(r.url()))contacts.push(r.url())});
  await p.addInitScript(()=>{
    window.actions=[];
    window.ipc={postMessage:raw=>{
      const m=JSON.parse(raw);
      if(['openExternal','copyImage','uploadImage','save','saveAs'].includes(m.op))actions.push(m);
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(text=>{
    rillNative({type:'opened',documentId:31,name:'稿件.md',size:94,text});draw(state.text.length);
  },source);
  await k.insertText('草稿');
  const bytes=()=>p.evaluate(()=>serialized());
  const expected=await bytes();
  assert.equal(expected,source+'草稿');
  const toggle=async()=>{await q('#view').click();await q('#readonly-mode').click()};
  await toggle();
  const other=await p.context().browser().newPage();
  try {
    await other.goto(p.url());await other.bringToFront();
    await other.locator('body[data-ready]').waitFor();
    await other.keyboard.insertText('旁边的文稿');
    await p.bringToFront();
    // Headless engines can keep both pages focused. Exercise the lifecycle
    // listeners even when the window manager omits the focus transition.
    await p.evaluate(()=>{
      window.dispatchEvent(new Event('blur'));window.dispatchEvent(new Event('focus'));
    });
    const link=q('a[data-external]');
    await link.focus();
    await k.insertText('不能插入');
    for(const key of ['Delete','Backspace','Control+z','Control+y']){
      await k.press(key);
      assert.ok(await p.evaluate(()=>!!document.querySelector('#paper')),key+' navigated to '+p.url());
    }
    await p.evaluate(()=>{
      const data=new DataTransfer();
      data.setData('text/plain','不能插入');
      data.items.add(new File(['invalid'],'坏.png',{type:'image/png'}));
      for(const type of ['paste','drop']){
        const e=new Event(type,{bubbles:true,cancelable:true});
        Object.defineProperty(e,type==='drop'?'dataTransfer':'clipboardData',{value:data});
        document.querySelector('#paper').querySelector('p').dispatchEvent(e);
      }
      document.querySelector('#paper').querySelector('input[type=checkbox]').click();
    });
    assert.equal(await bytes(),expected);
    assert.ok(await p.evaluate(()=>state.readOnly&&dirty&&!active));
    assert.equal(await q('#paper textarea').count(),0);
    assert.equal(await q('#paper input[type=checkbox]').isChecked(),false);
    await link.click({modifiers:['Shift']});
    assert.equal(await q('#web-action').count(),0);
    // Shift-click can extend a native selection. A fresh click is independent.
    await p.evaluate(()=>getSelection()?.removeAllRanges());
    await link.click();
    await q('#web-action').waitFor({timeout:1300});
    assert.equal(await q('#web-action p').textContent(),'example.invalid');
    assert.deepEqual(await p.evaluate(()=>actions),[]);
    await k.press('Escape');await link.press('Enter');await q('#web-accept').click();
    assert.deepEqual(await p.evaluate(()=>actions),[
      {op:'openExternal',url:'https://example.invalid/%E6%96%87',documentId:31}
    ]);
    assert.equal(await bytes(),expected);
    await toggle();
    await link.click();
    assert.equal(await q('#web-action').count(),0);
    assert.match(await f.inputValue(),/外部链接/);
    assert.deepEqual(contacts,[]);
  }finally{await other.close()}
  console.log('Read-only page survives switch, focus return, paste, drop, checkbox and keyboard; plain clicks confirm links only while locked');
});
