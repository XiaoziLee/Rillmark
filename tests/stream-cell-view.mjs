import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.evaluate(async()=>{
    const header='| A | B |\r\n| --- | --- |\n';
    const row='| 甲 | 重复🌏单元格 |\r\n';
    await webOpen(new File([header+row.repeat(120000)],'view.md'));
    await flow.jump({page:9,offset:501},undefined,false);
  });
  const target=q('#paper .table-fragment td').filter({hasText:'重复🌏单元格'});
  await target.nth(5).click();
  const cell=q('.table-fragment input:focus');
  await cell.fill('未存🌏结果');
  const before=await cell.evaluate(el=>{
    el.setSelectionRange(1,4,'backward');
    return streamGridPath.capture();
  });
  const toggle=async()=>{
    await q('#view').click();
    await q('#readonly-mode').click();
  };
  await toggle();
  assert.ok(await p.evaluate(()=>state.readOnly&&!active&&dirty));
  assert.equal(await q('.table-fragment input').count(),0);
  await toggle();
  await cell.waitFor();
  assert.deepEqual(await p.evaluate(()=>streamGridPath.capture()),before);
  await k.insertText('改');
  assert.equal(await cell.inputValue(),'未改结果');
  await toggle();
  await p.evaluate(()=>flow.jump({page:28,offset:300},undefined,false));
  await toggle();
  assert.ok(await p.evaluate(()=>!state.readOnly&&!active&&flow.store.pieces.some(p=>p.page===28)));
  assert.equal(await f.count(),0);
});
console.log('reading mode preserves a long table cell and backwards selection unless the reader navigated away');
