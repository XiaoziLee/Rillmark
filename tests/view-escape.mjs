import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await f.fill('原稿 abc');
  await f.evaluate(n=>n.setSelectionRange(0,2,'backward'));
  await q('#view').click();
  await q('#numbering-tree').click();
  // A pointer press may unfocus the previously selected option without
  // focusing a button in the current WebView. Escape must still dismiss it.
  await p.evaluate(()=>document.activeElement.blur());
  assert.equal(await p.evaluate(()=>document.activeElement===document.body),true);
  await k.press('Escape');
  assert.equal(await q('#view-panel').count(),0);
  assert.deepEqual(await f.evaluate(n=>[n===document.activeElement,n.selectionStart,n.selectionEnd,n.selectionDirection]),
    [true,0,2,'backward']);
  await q('#view').click();await q('#numbering-off').click();await k.press('Escape');
  assert.equal(await q('#view-panel').count(),0);
});
