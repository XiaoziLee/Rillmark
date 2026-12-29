import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  const check=await p.evaluate(()=>{
    const cases=[];
    for(const width of [1,2,6,32,64]){
      const header='|'+'a|'.repeat(width)+'\n|'+'---|'.repeat(width);
      for(const carry of [false,true]){
        const meta=carry?{blockKind:'table',tableHead:header}:null;
        const text=(carry?'':header+'\n')+'|x|\n'.repeat(2500);
        const ranges=call({op:'streamRanges',text,limit:4096,meta}).ranges;
        const plan=splitStreamTables(ranges,text,meta);
        if(plan.map(r=>text.slice(r.start,r.end)).join('')!==text)throw Error('changed Markdown');
        let rows=0;
        for(const r of plan){
          if(r.kind!=='table'||!r.partial)throw Error('lost table context');
          const n=r.lines-(r.start===0&&!carry?2:0);
          if(n>95||width*(n+1)>512)throw Error('projection budget');
          rows+=n;
        }
        cases.push(rows);
      }
    }
    return cases;
  });
  assert.deepEqual(check,Array(10).fill(2500));
  await p.evaluate(async()=>{
    await webOpen(new File(['| A |\n| --- |\n','|x|\n'.repeat(600000)],'narrow.md'));
    await flow.jump({page:24,offset:270},undefined,false);
  });
  const td=q('#paper .table-fragment td');
  await td.first().waitFor();
  assert.equal(await q('#paper .table-fragment pre').count(),0);
  const row=await p.evaluate(()=>{
    const table=blocks.find(b=>b.gridPart&&b.node.getBoundingClientRect().bottom>70);
    const at=table.start+table.gridPart.rowsEnd-4;
    const expected=flow.store.point(at+4);
    draw(at+1,at+1,{fragmentRow:at,col:0,still:true});
    return expected;
  });
  await k.press('Enter');
  await p.waitForFunction(point=>{
    const tab=streamGridPath.capture();
    return tab&&tab.point.page===point.page&&tab.point.offset===point.offset;
  },row);
  await q('.table-fragment input:focus').fill('跨行');
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size);
  assert.ok(await p.evaluate(()=>paper.querySelectorAll('td').length<1024&&flow.store.pieces.length<=3));
});
console.log('single-column and sparse long tables stay projected within row and cell budgets');
