import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;
    window.ipc={postMessage(){}};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  await f.fill('中🌿文');
  await f.evaluate(el=>{el.focus();el.setSelectionRange(1,3,'backward');window.previousField=el});
  const menu=command=>p.evaluate(command=>rillNative({type:'menu',command}),command);
  const scale=()=>p.evaluate(()=>Number(paper.style.getPropertyValue('--document-scale')));
  for(const [palette,themes] of [['light',['white','paper','mint']],['dark',['ink','wood','ocean']]]){
    for(const theme of themes){
      await menu('mac-'+theme);
      assert.deepEqual(await p.evaluate(()=>[document.documentElement.dataset.theme,
        document.documentElement.dataset.palette,document.activeElement===previousField,
        previousField.selectionStart,previousField.selectionEnd,previousField.selectionDirection,
        !!document.querySelector('#view-panel'),state.text]),[theme,palette,true,1,3,'backward',false,'中🌿文']);
    }
  }
  await menu('mac-zoom-in');assert.equal(await scale(),1.1);
  await menu('mac-zoom-reset');assert.equal(await scale(),1);
  await menu('mac-zoom-out');assert.equal(await scale(),.9);
  await menu('mac-zoom-gestures');
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('rillmark.documentZoom')).gestures),false);
  assert.equal(await q('#view-panel').count(),0);
  await menu('source');
  await menu('mac-paper');
  assert.equal(await q('html').getAttribute('data-theme'),'paper');
  assert.equal(await q('#raw').inputValue(),'中🌿文');
  await menu('mac-system');
  assert.equal(await p.evaluate(()=>localStorage.getItem('rillmark.appearance')),'system');
  await menu('source');await menu('mac-local-themes');
  await q('#local-close').waitFor();
  await menu('mac-ink');assert.equal(await p.evaluate(()=>localStorage.getItem('rillmark.appearance')),'system');
  await q('#local-close').click();
});
console.log('AppKit palette, local themes and zoom commands preserve edit focus and work in source mode');
