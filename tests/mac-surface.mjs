import {test} from './browser.mjs';
import assert from 'node:assert/strict';
for(const width of [520,1040])await test(async(p,k,f,q)=>{
  assert.equal(await q('#mac-controls').count(),0);
  await p.addInitScript(()=>{
    window.ipc={postMessage(){}};
    window.__rillMac=true;
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const menu=command=>p.evaluate(command=>rillNative({type:'menu',command}),command);
  const status=()=>p.evaluate(()=>[scrollPane.getBoundingClientRect().top,
    document.getElementById('editor-footer').offsetHeight,document.body.scrollWidth===innerWidth]);
  assert.deepEqual(await status(),[0,28,true]);
  assert.ok(await q('#mac-open-source').isVisible());
  assert.ok(await q('#count').isVisible());
  assert.ok(await q('#tools').isHidden());
  await f.fill('手记 🌿 文字');
  await f.evaluate(el=>{el.focus();el.setSelectionRange(3,5,'backward');window.testField=el});
  const selection=()=>p.evaluate(()=>[document.activeElement===testField,testField.selectionStart,
    testField.selectionEnd,testField.selectionDirection,state.text]);
  const before=await selection();
  await k.press('F10');assert.equal(await p.evaluate(()=>document.activeElement.id),'workspace');
  await k.press('Escape');assert.deepEqual(await selection(),before);
  await k.press('F6');assert.ok(await q('#tools').isVisible());
  await k.press('Escape');assert.deepEqual(await selection(),before);
  await q('#mac-show-format').click();
  assert.ok(await q('#tools').isVisible());
  await p.mouse.move(120,110);
  await q('#tools').waitFor({state:'hidden'});
  assert.deepEqual(await selection(),before);
  await menu('mac-word-count');assert.ok(await q('#stats-panel').isVisible());
  await k.press('Escape');assert.deepEqual(await selection(),before);
  await q('#mac-open-source').click();
  assert.equal(await q('#mac-open-source').getAttribute('aria-pressed'),'true');
  await q('#mac-open-source').click();
  assert.equal(await p.evaluate(()=>state.text),before[4]);
  await menu('mac-toolbar');await menu('mac-format-bar');
  assert.deepEqual(await status(),[46,38,true]);
  assert.ok(await q('#tools').isVisible());
  assert.ok(await q('#mac-controls').isHidden());
  await p.reload();await q('body[data-ready]').waitFor();
  assert.deepEqual(await status(),[46,38,true]);
  await menu('mac-toolbar');await menu('mac-format-bar');
  assert.deepEqual(await status(),[0,28,true]);
},{width,height:640});
console.log('Mac writing window, status shortcuts, formatting reveal and user preferences preserve the editor');
