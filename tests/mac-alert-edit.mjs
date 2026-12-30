import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const show=text=>p.evaluate(text=>rillNative({type:'opened',documentId:82,name:'Alerts.md',text}),text);
  const check=async(text,at)=>{
    assert.deepEqual(await f.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd]),[text,at,at]);
  };
  const live=q('.mac-structured > blockquote.markdown-alert');
  for(const [kind,title] of Object.entries({NOTE:'注意',Tip:'提示',IMPORTANT:'重要',warning:'警告',CAUTION:'当心'})){
    const header='> [!'+kind+']',prefix=header+'\n>\n> ',body='重复 🌱',next='\n>\n> **重复**';
    const raw=prefix+body+next;
    await show(raw);
    await q('#paper blockquote strong').click();
    assert.equal(await live.locator('.markdown-alert-title').textContent(),title);
    assert.equal(await live.locator('svg').count(),1);
    assert.equal(await live.locator('.mac-quote-gap').count(),1);
    const start=prefix.length+body.length+'\n>\n> '.length;
    await k.press('Meta+ArrowLeft');await check(raw,start);
    await k.press('ArrowLeft');await check(raw,prefix.length+body.length);
    await k.press('Meta+ArrowLeft');await check(raw,prefix.length);
    await k.press('ArrowLeft');await check(raw,prefix.length);
    await k.insertText('甲');await check(prefix+'甲'+body+next,prefix.length+1);
    await k.press('Meta+z');await check(raw,prefix.length);
    await k.press('Backspace');await check(header+body+next,header.length);
    await k.press('Meta+z');await check(raw,prefix.length);
    await live.locator('.markdown-alert-title').click();
    await check(raw,header.length);
    assert.equal(await live.count(),0);
    await k.press('Escape');
    assert.equal(await p.evaluate(()=>serialized()),raw);
  }
  const text='Outside\n\n> [!TIP]\n> Repeat\n>\n> - [ ] Repeat';
  await show(text);
  await q('#paper p').first().click();await k.press('Meta+ArrowRight');await k.press('Delete');
  assert.equal(await p.evaluate(()=>serialized()),text);
  await q('#paper li').click();
  assert.equal(await live.locator('.mac-live-task').count(),1);
  await live.locator('.mac-live-task').click();
  assert.equal(await p.evaluate(()=>serialized()),text.replace('[ ]','[x]'));
  await k.press('Meta+z');assert.equal(await p.evaluate(()=>serialized()),text);
  await k.press('Escape');
  await q('.markdown-alert-title svg').click();
  await check(text.slice(9),8);
  await k.press('Meta+/');
  assert.equal(await f.inputValue(),text);
  assert.equal(await live.count(),0);
});
console.log('Mac alerts preserve icons, repeated text, task offsets and a reversible header across edits');
