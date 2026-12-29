import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;
    window.events=[];window.ipc={postMessage:text=>events.push(JSON.parse(text))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const source='把 [亮度](#亮度) 提高 **两倍**。\n\n[附录](/tmp/附录.md)\n\n## 亮度';
  await p.evaluate(text=>rillNative({type:'opened',name:'手记.md',text,documentId:27}),source);
  const anchor=q('a[data-heading]'),doc=q('a[data-document]');
  await anchor.click();
  assert.equal(await q('.mac-link-address').textContent(),'#亮度');
  assert.equal(await q('.inline-sheet strong').textContent(),'两倍');
  assert.ok(await q('#heading-return').isHidden());
  await q('.mac-link-address').click();
  const where=await f.evaluate(el=>el.selectionStart);
  assert.ok(where>=source.indexOf('#')&&where<=source.indexOf(')'));
  await k.insertText('调');assert.equal(await p.evaluate(()=>state.text),source.slice(0,where)+'调'+source.slice(where));
  await k.press('Meta+z');await k.press('Escape');
  await doc.click();
  assert.equal(await q('.mac-link-address').textContent(),'/tmp/附录.md');
  assert.equal(await p.evaluate(()=>events.some(e=>e.op==='openLink')),false);
  await k.press('Escape');
  await anchor.click({modifiers:['Meta']});
  assert.ok(await q('#heading-return').isVisible());
  assert.deepEqual(await p.evaluate(()=>[state.caret,serialized(),dirty]),[source.indexOf('## 亮度'),source,false]);
});
console.log('Mac single-click edits link text and destination in place, Command-click follows the heading');
