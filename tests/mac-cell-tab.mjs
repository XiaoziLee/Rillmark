import {smartTab} from './helpers/smart-tab.mjs';
import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {setup,source} from './helpers/long-rows.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(smartTab);
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const focus=q('#paper input:focus');
  const check=async(value,at)=>assert.deepEqual(await focus.evaluate(el=>[
    el.value,el.selectionStart,el.selectionEnd,dirty]),[value,at,at,false]);
  const table='\ufeff| **天气** | 气温 |\r\n| --- | ---: |\r\n| 晴 | **约 _15_ 度** |';
  await p.evaluate(text=>loadFile({name:'数据.md',text}),table);
  await q('th strong').click();await focus.evaluate(el=>el.setSelectionRange(3,3));
  await k.press('Shift+Tab');await check('**天气**',0);
  await k.press('Shift+Tab');assert.ok(await q('.grid-size:focus').count());
  await k.press('Escape');
  await q('td').last().click();await focus.evaluate(el=>el.setSelectionRange(6,6));
  await k.press('Tab');await check('**约 _15_ 度**',8);
  await k.press('Tab');await check('**约 _15_ 度**',12);
  assert.equal(await q('tbody tr').count(),1);
  assert.equal(await p.evaluate(()=>serialized()),table);
  await k.insertText('左右');
  assert.equal(await p.evaluate(()=>serialized()),table.replace('度**','度**左右'));
  await k.press('Meta+z');assert.equal(await p.evaluate(()=>serialized()),table);

  for(const large of [false,true]){
    const draft='\ufeff'+(large?source:source.slice(0,320000).trimEnd()).replace('v17 | t17','左\\|🌙**亮** | $y_1$');
    await setup(p,draft);
    await p.evaluate(()=>atData(17));
    assert.equal(await p.evaluate(()=>state.large),large);
    await focus.evaluate(el=>el.setSelectionRange(6,6));
    await k.press('Shift+Tab');await check('左|🌙**亮**',4);
    await focus.evaluate(el=>el.setSelectionRange(7,7));
    await k.press('Tab');await check('左|🌙**亮**',9);
    await k.press('Tab');
    assert.deepEqual(await focus.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd]),['$y_1$',0,5]);
    await k.press('ArrowRight');await check('$y_1$',5);
    await k.press('ArrowLeft');await k.press('Tab');await check('$y_1$',5);
    await k.insertText('图');
    const exact=()=>p.evaluate(async expected=>{
      const text=state.large?new TextDecoder('utf-8',{ignoreBOM:true}).decode(
        await patchedWebDocument(browserFile,sortedPatches()).arrayBuffer()):serialized();
      return text===expected;
    },draft.replace('$y_1$','$y_1$图'));
    assert.ok(await exact());
    await k.press('Meta+z');await p.waitForFunction(()=>!dirty);
    await k.press('Meta+Shift+z');await p.waitForFunction(()=>dirty);
    assert.ok(await exact());
    await k.press('Meta+z');await p.waitForFunction(()=>!dirty);
  }
});
console.log('Mac Tab in ordinary, dense and disk-backed tables exits formatting before moving cells');
