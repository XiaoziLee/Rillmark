import {test} from './browser.mjs';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const file='docs/试写-灰度.md';
const original=await readFile(file,'utf8');
await test(async(p,k,f,q)=>{
  const chooser=p.waitForEvent('filechooser');
  await q('#open').click();
  await (await chooser).setFiles(file);
  await q('#paper h1').waitFor();
  assert.equal(await q('#paper h1').innerText(),'一张照片里的黑与白');
  assert.deepEqual(await q('#paper table tbody td').allTextContents(),['10','50','50','128','168','168','230','270','255']);
  assert.equal(await q('#paper math .rm-three-cases mtr').count(),3);
  assert.equal(await q('#paper math mfrac').count(),4);
  await q('#source').click();
  assert.equal(await f.inputValue(),original);
});
console.log('Grayscale sample renders three branches, four weights and an exact source round trip');
