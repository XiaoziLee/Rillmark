import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  const header='## 相邻章节\n\n|名字|值|\n|---|---|\n|甲|';
  const prefix='a'.repeat(65536-2-Buffer.byteLength(header)-1)+'\n\n';
  const sample=header+'🌍|\n|乙|2|\n\n$$\n\\int_0^1 x^2 \\, dx\n$$\n\n- [ ] 复查\n\n';
  await p.evaluate(async({prefix,sample})=>webOpen(new File([prefix,sample,'段落\n\n'.repeat(270000)],'边界.md')),{prefix,sample});
  await p.evaluate(async pos=>{
    await flow.jump({page:0,offset:pos},undefined,false);
  },prefix.length);
  await p.waitForFunction(()=>flow.store.pieces.length>1);
  await q('.flow-run td').first().waitFor();
  assert.deepEqual(await q('.flow-run td').allTextContents(),['甲','🌍','乙','2']);
  await q('td').nth(1).click();
  await q('td input').nth(1).fill('世界');
  await k.press('Escape');
  assert.equal(await q('td').nth(1).textContent(),'世界');
  await q('.flow-run math').first().waitFor();
  assert.equal(await q('.flow-run math msup').count(),1);
  await k.press('Control+z');
  await k.press('Escape');
  assert.equal(await q('td').nth(1).textContent(),'🌍');
  assert.equal(await p.evaluate(()=>pageEdits.size),0);
});
console.log('interactive multi-byte table row at a storage seam and adjacent typeset math OK');
