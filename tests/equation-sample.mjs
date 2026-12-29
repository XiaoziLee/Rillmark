import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source=await readFile('docs/公式与图表.md','utf8');
await test(async(p,k,f,q)=>{
  await p.evaluate(text=>loadFile({name:'公式与图表.md',text}),source);
  await q('#inline').click();
  await p.evaluate(()=>document.fonts.ready);
  assert.equal(await q('math[display=block]').count(),3);
  assert.equal(await q('#paper merror').count(),0);
  assert.ok(await q('math mfrac').count()>=5);
  assert.equal(await q('math msqrt').count(),1);
  assert.equal(await q('#paper td').count(),9);
  assert.equal(await q('#paper .diagram-node').count(),4);
  assert.equal(await q('#paper input[type=checkbox]').count(),3);
  await q('#source').click();
  assert.equal(await f.inputValue(),source);
})
