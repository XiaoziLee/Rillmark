import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(25000);
  const prefix='# 序\n\n'+'abc '.repeat(520000)+'\n\n'+ '## 重复\n\n'.repeat(20000);
  const source=prefix+'## 章末\n\n正文\n\n### 批注\n\n内容\n\n## 边界\n\n不可见';
  const pick=p.waitForEvent('filechooser');
  await q('#open').click();
  await (await pick).setFiles({name:'长目录.md',mimeType:'text/markdown',buffer:Buffer.from(source)});
  await q('#paper.continuous .flow-run').first().waitFor();
  await p.evaluate(()=>{window.printed=0;window.print=()=>printed++});
  async function choose(){
    await q('#export').click();await q('#print-chapter').click();
    await q('#chapter-picker option').first().waitFor({state:'attached'});
  }
  await choose();
  const query=q('#chapter-picker input'),options=q('#chapter-picker option'),info=q('#chapter-picker output');
  assert.equal(await options.count(),300);
  assert.match(await info.innerText(),/300/);
  await query.fill('重复');await query.fill('章末');
  const late=options.filter({hasText:'章末'}).first();
  await late.waitFor({state:'attached'});
  assert.equal(await late.getAttribute('value'),'20001');
  assert.match(await info.innerText(),/边界/);
  await query.fill('#20003');
  await options.filter({hasText:'批注'}).first().waitFor({state:'attached'});
  assert.equal(await options.count(),1);
  await query.fill('#20002');
  await late.waitFor({state:'attached'});
  await q('#chapter-picker [type=submit]').click();
  await p.waitForFunction(()=>printed===1);
  const text=await q('#print-document').innerText();
  assert.match(text,/章末[\s\S]*批注[\s\S]*内容/);assert.doesNotMatch(text,/边界|不可见|重复/);
  await p.evaluate(()=>dispatchEvent(new Event('afterprint')));
  await choose();await query.fill('不存在');await k.press('Escape');
  await q('#chapter-picker').waitFor({state:'detached'});
  assert.deepEqual(await p.evaluate(()=>[pageBusy,printed,pageEdits.size]),[false,1,0]);
});
console.log('Chapter selection past 20,000 headings, bounded list, ordinal search, hidden siblings and cancel OK');
