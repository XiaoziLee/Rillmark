// Exercise a complete local reference edit in the English sample.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from '../browser.mjs';
import {writeSample} from '../helpers/sample-png.mjs';

const text=await readFile('docs/mac-0.33.20/Light.md','utf8');
await test(async(p,k,f,q)=>{
  await p.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    localStorage.setItem('rillmark.tab.formats','1');
    window.ipc={postMessage:s=>sent.push(JSON.parse(s))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(text=>rillNative({type:'opened',name:'Light.md',text,documentId:53}),text);
  const links=q('#paper a[data-heading="Spectrum"]');
  assert.deepEqual(await links.allTextContents(),['first line','second line']);
  await links.first().click();
  const sheet=q('.inline-sheet');
  assert.equal(await sheet.locator('.mac-link-address').textContent(),'blue');
  assert.equal(await sheet.locator('a').nth(1).textContent(),'second line');
  assert.equal(await sheet.locator('msub').count(),2);
  assert.equal(await q('#paper table tbody tr').count(),3);
  await p.evaluate(async()=>{
    await document.fonts.ready;
    window.kept=[...paper.querySelectorAll('.inline-sheet math')];
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
  });
  await writeSample('light-edit.png',await p.screenshot({animations:'disabled',
    clip:{x:40,y:32,width:880,height:612}}));
  await f.evaluate(el=>{
    const i=el.value.indexOf('first');
    el.setSelectionRange(i,i+5,'backward');
  });
  await k.insertText('shorter');
  const changed=text.replace('first line','shorter line');
  assert.equal(await p.evaluate(()=>serialized()),changed);
  await k.press('Tab');
  assert.equal(await sheet.locator('.mac-link-address').count(),0);
  assert.deepEqual(await sheet.locator('a').allTextContents(),['shorter line','second line']);
  assert.ok(await p.evaluate(()=>kept.length===2&&kept.every(m=>m.isConnected)));
  await k.press('Meta+z');
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  await k.press('Meta+Shift+z');
  await sheet.locator('a').nth(1).click({modifiers:['Meta']});
  assert.equal(await p.evaluate(()=>state.caret),changed.indexOf('## Spectrum'));
  await k.press('Meta+s');
  assert.equal(await p.evaluate(()=>sent.filter(m=>m.op==='save').at(-1).text),changed);
},{width:960,height:800});
console.log('The first label changed, both wavelengths stayed mounted, and the second link reached the spectrum table');
