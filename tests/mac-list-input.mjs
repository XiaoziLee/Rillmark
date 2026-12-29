import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=async(text='')=>p.evaluate(text=>loadFile({name:'日程.md',text}),text);
  const raw=()=>p.evaluate(()=>state.text);
  const at=()=>f.evaluate(el=>el.selectionStart);
  for(const [token,next] of [['- ','- '],['+ ','+ '],['* ','* '],['9. ','10. '],['1) ','2) ']]){
    await open();await f.focus();
    await k.type(token);
    const tag=token.length>2?'ol':'ul',items=q('.mac-structured '+tag+'>li');
    assert.ok(await items.first().isVisible(),token);
    if(tag==='ol')assert.equal(await q('.mac-structured ol').first().getAttribute('start'),token[0]);
    await k.insertText('第一项');await k.press('Enter');
    const source=token+'第一项\n'+next;
    assert.equal(await raw(),source);assert.equal(await items.count(),2);
    await k.press('ArrowLeft');assert.equal(await at(),token.length+3);
    await k.press('ArrowRight');assert.equal(await at(),source.length);
    await k.insertText('第二项');assert.deepEqual(await items.allTextContents(),['第一项','第二项']);
    await k.press('Enter');await k.press('Enter');await k.insertText('正文');
    assert.equal(await raw(),source+'第二项\n\n正文');
    assert.equal(await f.inputValue(),'正文');
    assert.equal(await q('#paper li').count(),2);
    await k.press('Meta+/');assert.equal(await f.inputValue(),source+'第二项\n\n正文');
    await k.press('Meta+/');
  }
  await open();await f.focus();await k.type('- a');await k.press('Enter');await k.type('b');
  await k.press('Tab');assert.equal(await q('.mac-structured ul ul li').textContent(),'b');
  await k.press('Shift+Tab');assert.equal(await raw(),'- a\n- b');
  await k.press('Enter');await k.press('Backspace');assert.equal(await q('.mac-structured').count(),0);
  for(const source of ['-4','2026.12.29','---','***','-word']){
    await open();await f.fill(source);assert.equal(await q('.mac-structured').count(),0);
  }
});
console.log('Mac live bullets, numbered lists, arrows across markers, nested Tab and empty-line exit');
