import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  const reload=async()=>{await p.reload();await q('body[data-ready]').waitFor()};
  const bar=q('#selection-tools');
  const select=async()=>{
    await p.evaluate(()=>loadFile({name:'光影.md',text:'### 光与影\n\n观察 **original gray**。'}));
    await q('#paper strong').dblclick();
    await q('.mac-text-selection').waitFor();
    await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await f.evaluate(e=>e.value.slice(e.selectionStart,e.selectionEnd)),'original');
  };
  const toggle=async on=>{
    await p.evaluate(()=>rillNative({type:'menu',command:'preferences'}));
    await q('#preferences input[type=search]').fill('选区工具栏');
    const button=q('#show-selection');
    assert.equal(await button.getAttribute('aria-pressed'),String(!on));
    await button.click();await q('#pref-done').click();
    assert.equal(await p.evaluate(()=>localStorage.getItem('rillmark.selection')),on?'1':'0');
  };
  await reload();await select();
  assert.ok(await bar.isHidden());
  assert.ok(await q('#paper h3').evaluate(el=>{
    const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.left+12,r.y+r.height/2));
  }));
  await k.press('F6');assert.ok(await q('#tools').isVisible());await k.press('Escape');
  await p.evaluate(()=>rillNative({type:'menu',command:'italic'}));
  assert.equal(await f.inputValue(),'观察 ***original* gray**。');
  await k.press('Meta+z');
  await toggle(true);await reload();await select();
  await bar.waitFor();await q('#selection-tools [data-format=italic]').click();
  assert.equal(await f.inputValue(),'观察 ***original* gray**。');
  await toggle(false);await reload();await select();assert.ok(await bar.isHidden());
});
console.log('Mac selection leaves the preceding line readable while F6, menu formatting and opt-in tools remain available');
