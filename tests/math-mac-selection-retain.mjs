import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const term='\\(\\frac{3}{4}\\)';
  const text='潮水 **上午** '+term+'，下午 '+term+'。';
  await p.evaluate(text=>{
    loadFile({name:'Tides.md',text});draw(0);
    window.kept=[...paper.querySelectorAll('.inline-sheet mfrac')];
  },text);
  const same=()=>p.evaluate(()=>kept.length===2&&kept.every((m,i)=>
    m.isConnected&&m===paper.querySelectorAll('.inline-sheet mfrac')[i]));
  const settle=()=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  await f.selectText();
  await settle();
  assert.equal(await q('.inline-typeset-math.mac-text-selection').count(),2);
  assert.ok(await same(),'selecting the paragraph should preserve both fractions');
  await f.evaluate(el=>el.setSelectionRange(el.value.indexOf('上午'),el.value.indexOf('上午')+2));
  await settle();
  assert.equal(await q('.inline-typeset-math.mac-text-selection').count(),0);
  assert.equal(await q('.inline-sheet strong .mac-text-selection').textContent(),'上午');
  assert.ok(await same());
  await k.insertText('清晨🌊');
  const after=text.replace('上午','清晨🌊');
  assert.equal(await p.evaluate(()=>serialized()),after);
  assert.ok(await same());
  await q('.inline-sheet mfrac').nth(1).click();
  assert.deepEqual(await f.evaluate(el=>[el.selectionStart,el.value.slice(el.selectionStart,el.selectionEnd)]),
    [after.lastIndexOf(term)+2,term.slice(2,-2)]);
  await k.insertText('x+1');
  await k.press('Meta+z');
  assert.equal(await p.evaluate(()=>serialized()),after);
});
console.log('Selecting a paragraph and revising a bold label never detach its two neighboring fractions');
