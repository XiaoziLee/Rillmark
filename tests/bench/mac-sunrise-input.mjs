// Reproduce the empty-document exercise from the Mac writing guide.
import {test} from '../browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:raw=>sent.push(JSON.parse(raw))};
  });
  await p.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(()=>rillNative({type:'opened',name:'日出.md',text:'',documentId:135}));
  const raw=()=>p.evaluate(()=>state.text);
  await f.focus();
  for(let level=1;level<=3;level++){
    await k.press('Shift+Digit3');
    assert.ok(await q('.mac-structured h'+level).isVisible());
    assert.equal(await raw(),'#'.repeat(level));
  }
  await k.press('Space');
  assert.equal(await q('.mac-structured h3').textContent(),'### ');
  await k.insertText('河边的日出');await k.press('Enter');
  assert.equal(await q('h3').textContent(),'河边的日出');
  await k.press('Shift+Period');await k.press('Space');
  const quote=q('.mac-structured > blockquote');
  assert.ok(await quote.evaluate(el=>parseFloat(getComputedStyle(el).borderLeftWidth)>1));
  await k.insertText('天亮前');await k.press('Enter');await k.insertText('天亮后');
  assert.deepEqual(await quote.locator('.mac-quote-line').allTextContents(),['天亮前','天亮后']);
  await p.waitForFunction(()=>document.querySelector('#count').textContent==='11 字');
  await p.evaluate(async()=>{await document.fonts.ready;await new Promise(requestAnimationFrame)});
  await p.screenshot({path:'test-results/sunrise-quote.png',animations:'disabled'});
  await k.press('Enter');await k.press('Enter');
  const text='### 河边的日出\n\n> 天亮前\n>\n> 天亮后\n\n';
  assert.equal(await raw(),text);
  assert.equal(await f.inputValue(),'');
  await q('#paper h3').click();await k.press('Meta+ArrowLeft');
  await k.press('Backspace');assert.equal(await raw(),text.slice(4));
  await k.press('Meta+z');assert.equal(await raw(),text);
  await k.press('Meta+/');assert.equal(await f.inputValue(),text);
  await k.press('Meta+/');await k.press('Meta+s');
  assert.equal(await p.evaluate(()=>sent.filter(m=>m.op==='save').at(-1)?.text),text);
  console.log('Mac blank draft to two quoted paragraphs, unstyle heading, undo, source and exact save passed');
},{width:860,height:390});
