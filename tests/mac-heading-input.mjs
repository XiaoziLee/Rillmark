import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.ipc={postMessage(){}};window.__rillMac=true});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=async(text='')=>p.evaluate(text=>rillNative({type:'opened',text,name:'标题.md',documentId:12}),text);
  const value=()=>p.evaluate(()=>state.text);
  const at=()=>f.evaluate(el=>el.selectionStart);
  const h=level=>q('.mac-structured h'+level);
  for(let level=1;level<=6;level++){
    const prefix='#'.repeat(level);
    await open();await f.focus();await k.type(prefix);
    assert.ok(await h(level).isVisible());
    await k.press('Space');
    assert.equal(await h(level).textContent(),prefix+' ');
    assert.ok(await h(level).isVisible());
    await k.insertText('光与影');
    assert.equal(await h(level).textContent(),prefix+' 光与影');
    const raw=prefix+' 光与影';
    assert.equal(await value(),raw);
    await k.press('ArrowLeft');assert.equal(await at(),raw.length-1);
    assert.equal(await h(level).textContent(),prefix+' 光与影');
    await k.insertText('倒');await k.press('ArrowRight');await k.press('Enter');
    assert.equal(await value(),prefix+' 光与倒影\n\n');
    assert.equal(await q('#paper h'+level).textContent(),'光与倒影');
    assert.equal(await f.inputValue(),'');
    await k.insertText('正文');await q('#paper h'+level).click();
    assert.equal(await h(level).textContent(),'光与倒影');
    await k.press('Meta+ArrowLeft');assert.equal(await at(),prefix.length+1);
    await k.press('Backspace');assert.equal(await value(),'光与倒影\n\n正文');
    await k.press('Meta+z');assert.equal(await value(),prefix+' 光与倒影\n\n正文');
    assert.equal(await at(),prefix.length+1);
    await k.press('Meta+Shift+z');assert.equal(await value(),'光与倒影\n\n正文');
  }
  await open('### 一段 **重点** 与 $x$\n\n普通段');
  await q('h3 strong').click();assert.equal(await h(3).locator('strong').textContent(),'重点');
  assert.equal(await h(3).locator('math').count(),1);
  await k.press('Meta+/');assert.equal(await f.inputValue(),'### 一段 **重点** 与 $x$\n\n普通段');
  assert.equal(await q('.mac-structured').count(),0);
  await k.press('Meta+/');
  for(const text of ['####### 文字','#标签','看 ### 标题','\\### 文字','    ### code']){
    await open();await f.fill(text);
    assert.equal(await q('.mac-structured').count(),0);
    assert.equal(await value(),text);
  }
});
console.log('Mac # through ###### respond to typing, caret, Return, unstyle, undo, inline math and source');
