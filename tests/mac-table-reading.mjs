import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCellFile} from './helpers/mac-cell-file.mjs';

await test(async(p,k,f,q)=>{
  await macCellFile(p,q,true,true);
  await k.press('Escape');
  const headings=new Set();
  for(const top of [2691,3548,4900,6701,7325]){
    await p.evaluate(y=>{scrollPane.scrollTop=y},top);
    await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    const sample=await p.evaluate(()=>{
      const view=scrollPane.getBoundingClientRect();
      const tr=[...paper.querySelectorAll('.table-fragment tbody tr')].find(el=>{
        const r=el.getBoundingClientRect();
        return r.top>=view.top&&r.bottom<=view.bottom;
      });
      const mark=flow.readingBookmark(new Map());
      const pos=flow.store.local(mark),b=blocks.find(b=>b.start<=pos&&pos<b.end);
      const rect=streamTable.rowBox(b,pos);
      const stale=streamTable.rowBox(b,pos+1);
      return {mark,expected:tr.cells[0].textContent,top:tr.getBoundingClientRect().top-view.top,
        actual:rect?.top-view.top,stale:!!stale,repeated:b.gridPart.repeated,
        synthetic:tr.closest('table').tHead.hasAttribute('data-repeated')};
    });
    const {mark,expected,actual,stale,repeated}=sample;
    assert.ok(mark.sample.startsWith('| '+expected+' |'),JSON.stringify(sample));
    assert.equal(mark.glyph,'row');assert.equal(mark.dy,sample.top);
    assert.equal(actual,sample.top);assert.equal(stale,false);
    assert.equal(repeated,sample.synthetic);
    headings.add(repeated);
  }
  assert.equal(headings.size,2);
});
console.log('A long Mac table bookmarks the exact first visible physical row, excluding each synthetic heading');
