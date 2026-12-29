import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.evaluate(async()=>{
    const header='| A | B | C | D | E | F |\r\n| --- | --- | --- | --- | --- | --- |\r\n';
    const row=i=>'| '+(i%9<3?'跨度':'一')+' | '+(i%9<3?'一':'跨度跨度跨度')+' | '+('行 | ').repeat(3)+
      '[乙](https://example.org/'+'x'.repeat(500)+') |\r\n';
    await webOpen(new File([header+Array.from({length:4700},(_,i)=>row(i)).join('')],'列表.md'));
  });
  const parts=q('#paper .table-fragment>.table');
  const aligned=async left=>{
    await p.waitForFunction(left=>{
      const tables=[...paper.querySelectorAll('.table-fragment>.table')];
      return tables.length>=2&&tables.every(t=>t.scrollLeft===left);
    },left);
    const columns=await parts.evaluateAll(tables=>tables.map(table=>[...table.querySelectorAll('th')]
      .map(cell=>cell.getBoundingClientRect().width)));
    assert.equal(columns[0].length,6);
    for(const widths of columns)assert.deepEqual(widths,columns[0]);
  };
  await aligned(0);
  await parts.first().evaluate(el=>el.scrollLeft=92);
  await aligned(92);
  const repeated=q('#paper [data-repeated] th');
  await repeated.nth(2).click();
  assert.match(await q('#toast').textContent(),/原表头/);
  assert.equal(await f.count(),0);
  assert.ok(await p.evaluate(()=>!dirty&&pageEdits.size===0));
  await p.evaluate(()=>flow.jump({page:24,offset:3527},undefined,false));
  await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending'));
  await aligned(92);
  assert.equal(await q('#paper thead:not([data-repeated])').count(),0);
  await parts.nth(1).evaluate(el=>el.scrollLeft=125);
  await aligned(125);
  assert.ok(await p.evaluate(()=>flow.store.pieces.length<=3&&blocks.length<12));
},{width:480,height:800});
console.log('wide table fragments preserve measured columns and horizontal offset after a distant jump');
