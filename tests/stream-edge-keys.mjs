import assert from 'node:assert/strict';
import {test} from './browser.mjs';

// On Mac, Chromium can bubble End from a textarea already at its last
// character into a smooth scroll of the entire virtual document. The
// active field disappears several frames after the next keystroke.
await test(async(p,k,f)=>{
  const line='开头 **重点** 和 **新词**';
  await p.evaluate(async line=>{
    await webOpen(new File([line+'\n\n','其他段落\n\n'.repeat(180000),'最后一段'],'首尾.md'));
    draw(line.length);
  },line);
  const verify=async(key,value)=>{
    const before=await p.evaluate(()=>scrollPane.scrollTop);
    await k.press(key);
    // Give default smooth scrolling time to start, independently of IME.
    await p.waitForTimeout(320);
    assert.deepEqual(await p.evaluate(()=>[active?.field?.value,active?.field===document.activeElement,
      scrollPane.scrollTop,dirty]),[value,true,before,false]);
  };
  await verify('End',line);
  await k.press('Control+End');
  await p.waitForFunction(()=>active?.field?.value==='最后一段'&&!flow.reading);
  await f.evaluate(el=>el.setSelectionRange(0,0));
  await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await verify('Home','最后一段');
  await k.press('Control+Home');
  await p.waitForFunction(text=>active?.field?.value===text&&!flow.reading,line);
  assert.ok(await p.evaluate(()=>scrollPane.scrollTop===0&&!pageEdits.size));
  // Do not swallow native selection extension, or movement inside the field.
  assert.ok(await f.evaluate(el=>{
    const send=shiftKey=>el.dispatchEvent(new KeyboardEvent('keydown',{
      key:'End',bubbles:true,cancelable:true,shiftKey
    }));
    el.setSelectionRange(2,2);if(!send(false))return false;
    el.setSelectionRange(el.value.length,el.value.length);
    return send(true)&&!send(false);
  }));
});
