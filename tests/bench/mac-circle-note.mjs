import {test} from '../browser.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const source=readFileSync('docs/河面上的涟漪.md','utf8');
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(text=>loadFile({name:'河面上的涟漪.md',text}),source);
  const math=q('#paper math[display=block]');
  assert.equal(await math.count(),4);
  for(const [i,label] of ['(1)','(2)','(3)','(A)'].entries())
    assert.ok((await math.nth(i).textContent()).endsWith(label));
  assert.equal(await q('#paper a[data-equation]').textContent(),'(3)');
  assert.equal(await math.nth(2).locator('msup').count(),3);
  await math.nth(2).click();
  await f.evaluate(el=>{const pos=el.value.indexOf('x-2')+2;el.setSelectionRange(pos,pos+1,'backward')});
  await k.insertText('3');
  assert.equal(await p.evaluate(()=>serialized()),source.replace('x-2','x-3'));
  await q('.equation-preview msup').first().waitFor();
  assert.match(await q('.equation-preview').textContent(),/x−3/);
  await k.press('Meta+z');await k.press('Escape');
  assert.equal(await p.evaluate(()=>serialized()),source);
  assert.equal(await q('#paper a[data-equation]').textContent(),'(3)');
});
console.log('The local circle note resolves its macros, auto numbers and explicit tag and restores its exact source on undo');
