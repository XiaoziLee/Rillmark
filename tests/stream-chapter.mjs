import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(15000);
  const bounds=await p.evaluate(()=>{
    const rows=[1,3,4,2,1].map((level,offset)=>({level,page:0,offset}));
    const found=chapterMatches(''),partial=chapterMatches('a',2);
    rows.forEach((row,index)=>{
      row.key=index===3?'b':'a';found.visit(row,index);partial.visit(row,index);
    });
    return [found.ranges.get(0).end.offset,found.ranges.get(1).end.offset,
      !found.ranges.get(4).end,found.ranges.get(3).end.offset,partial.extra,
      partial.ranges.size,partial.ranges.get(1).end.offset,partial.ranges.get(0).end.offset];
  });
  assert.deepEqual(bounds,[4,3,true,4,true,2,3,4]);
  const begin='\ufeff# 同名🌒\r\n\r\n前页\r\n\r\n~~~md\r\n# 围栏内\r\n~~~\r\n\r\n';
  const prefix=begin+'a'.repeat(32*65536-Buffer.byteLength(begin)-6)+'\r\n\r\n';
  const input=prefix+'# 同名🌒\r\n\r\n## 第三节\r\n\r\n|量|值|\r\n|---|---|\r\n|甲|42|\r\n\r\n'+
    '$$\r\n\\frac{3}{7}\r\n$$\r\n\r\n# 末章\r\n\r\n尾页';
  await p.evaluate(()=>{window.countPrint=0;window.print=()=>countPrint++});
  const open=p.waitForEvent('filechooser');
  await q('#open').click();
  await (await open).setFiles({name:'章节.md',mimeType:'text/markdown',buffer:Buffer.from(input)});
  await q('#paper.continuous .flow-run').first().waitFor();
  await k.press('Control+End');
  await p.waitForFunction(()=>flow.cursor().page===flow.store.total-1&&document.querySelector('textarea:focus'));
  await k.insertText('未写入');
  async function choose(){
    await q('#export').click();await q('#print-chapter').click();
    await q('#chapter-picker option').first().waitFor({state:'attached'});
  }
  const list=q('#chapter-picker select');
  await choose();
  assert.equal(await list.locator('option').count(),4);
  await k.press('Escape');
  await q('#chapter-picker').waitFor({state:'detached'});
  assert.deepEqual(await p.evaluate(()=>[countPrint,pageBusy]),[0,false]);
  await choose();
  await q('#chapter-picker input').fill('同名');
  assert.equal(await list.locator('option').count(),2);
  await list.selectOption('1');
  assert.match(await q('#chapter-picker output').textContent(),/末章/);
  await q('#chapter-picker [type=submit]').click();
  await p.waitForFunction(()=>countPrint===1);
  const print=q('#print-document');
  assert.equal(await print.locator('h1').count(),1);
  assert.match(await print.locator('h1').textContent(),/同名🌒/);
  assert.equal(await print.locator('h2').textContent(),'第三节');
  assert.equal(await print.locator('td').last().textContent(),'42');
  assert.equal(await print.locator('mfrac').count(),1);
  assert.doesNotMatch(await print.textContent(),/前页|末章|尾页|未写入/);
  await p.evaluate(()=>dispatchEvent(new Event('afterprint')));
  await choose();
  await list.selectOption('3');
  await q('#chapter-picker [type=submit]').click();
  await p.waitForFunction(()=>countPrint===2);
  assert.match(await print.textContent(),/尾页未写入/);
  assert.equal(await print.locator('table').count(),0);
  await p.evaluate(()=>dispatchEvent(new Event('afterprint')));
  assert.deepEqual(await p.evaluate(()=>[pageBusy,pageEdits.size]),[false,1]);
});
console.log('Chapter print respects duplicate and split headings, CRLF, nesting, limits, cancel and unsaved text');
