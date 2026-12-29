import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,at)=>p.evaluate(({text,at})=>{loadFile({name:'输入.md',text});draw(at)}, {text,at});
  const check=async text=>assert.equal(await p.evaluate(()=>serialized()),text);
  await open('观察 **sunrise**',9);await k.press('Tab');await k.insertText('甲');
  await check('观察 **sunr\t甲ise**');
  await open('',0);await k.press('Meta+b');await k.press('Tab');await k.insertText('后');
  await check('**\t后**');
  await open('「晨光」',3);await k.press('Tab');await check('「晨光\t」');
  await open('观察 **晨光**',6);await k.press('Meta+,');await q('#preferences input').first().fill('智能 Tab');
  for(const key of ['formats','closers']){
    assert.equal(await q('#tab-'+key).getAttribute('aria-pressed'),'false');
    await q('#tab-'+key).click();
  }
  await q('#pref-done').click();
  await p.reload();await q('body[data-ready]').waitFor();
  await open('观察 **晨光**',6);await k.press('Tab');
  assert.deepEqual(await f.evaluate(t=>[serialized(),t.selectionStart,dirty]),['观察 **晨光**',9,false]);
  await open('「晨光」',3);await k.press('Tab');await check('「晨光」');
  assert.equal(await f.evaluate(t=>t.selectionStart),4);
});
console.log('Mac Tab inserts whitespace by default and respects the saved style navigation preference');
