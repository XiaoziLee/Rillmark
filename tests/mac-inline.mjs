import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,field,q)=>{
  const md='\ufeff价格 $2 和 $3，\x60$x$\x60 与 $x$ 和 \\(y^2\\)\r\n';
  const open=async()=>{
    await p.reload();await q('body[data-ready]').waitFor();
    await p.evaluate(text=>rillNative({type:'opened',text,documentId:12,name:'手记.md'}),md);
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[md,false]);
  };
  assert.equal(await p.evaluate(()=>state.inline),false);
  await p.addInitScript(()=>{window.ipc={postMessage(){}}});
  await open();assert.equal(await q('p math').count(),0);
  await p.addInitScript(()=>{window.__rillMac=true});
  await open();
  assert.equal(await q('#inline').getAttribute('aria-pressed'),'true');
  assert.equal(await q('p math').count(),2);
  assert.equal(await q('p code').textContent(),'$x$');
  assert.match(await q('p').textContent(),/价格 \$2 和 \$3/);
  await q('p math').first().click();await k.press('ArrowRight');await k.type('^3');
  assert.equal(await q('.inline-preview msup').count(),1);
  await k.press('Meta+z');await k.press('Escape');
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[md,false]);
  await k.press('Meta+,');
  await q('#preferences input').first().fill('公式');
  await q('#pref-inline').click();await q('#pref-save-math').click();await q('#pref-done').click();
  await open();
  assert.equal(await q('#inline').getAttribute('aria-pressed'),'false');
  assert.equal(await q('p math').count(),0);
});
console.log('Mac renders inline equations by default and retains explicit opt-out, currency and literal code');
