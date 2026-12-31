import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {quoteDocument} from './helpers/mac-quote-document.mjs';

await test(async(p,k,f,q)=>{
  const open=await quoteDocument(p,q);
  const rows=Array.from({length:48000},(_,i)=>'1. Coast '+i+' **岸** 🌿'+(i%2?'\r\n':'\n')).join('');
  // Exactly the same row labels and repeated markers occur farther down.
  // Only the first list has lost its initial item.
  const mid='\r\n### Evening\r\n\r\n',first='> Dawn',body='8. Pine\n';
  const rest=rows+mid+'27. Pine\n'+rows+'\r\nEnd';
  const raw='\ufeff'+first+'\r\n\r\n'+body+rest,merged='\ufeff'+first+'Pine\r\n\n'+rest;
  const check=await open(raw,first.length,'disk');
  await k.press('Delete');await check(merged,first.length);
  const visit=async(page,origin,edit=false)=>{
    await p.evaluate(async({page,edit})=>{
      await flow.jump({page,offset:128},undefined,edit);
      if(edit)window.original=active.field;
    },{page,edit});
    await p.waitForFunction(()=>!pageBusy&&!flow.reading&&
      !paper.hasAttribute('data-context-pending')&&!!paper.querySelector('ol li strong'));
    if(edit)assert.ok(await p.evaluate(()=>active?.field===original&&document.activeElement===original&&active.block.kind==='list'));
    const result=await p.evaluate(()=>{
      const start=flow.store.pieces[0].page;
      const rows=[...paper.querySelectorAll('ol')].flatMap(ol=>{
        const m=/Coast (\d+) /.exec(ol.firstElementChild?.textContent);
        return m?[[ol.start,Number(m[1])]]:[];
      });
      return {start,rows};
    });
    assert.ok(result.start>0&&result.rows.length>1);
    for(const [actual,i] of result.rows)assert.equal(actual,i+origin,JSON.stringify({page,i,actual,origin}));
  };
  for(const [page,origin] of [[10,8],[29,28],[8,8]])await visit(page,origin,page===10);
  await k.press('Meta+z');await check(raw,first.length);
  await visit(8,9);
  await k.press('Meta+Shift+z');await check(merged,first.length);
  await visit(10,8);
  await p.evaluate(()=>flow.jump({page:0,offset:6}));
  await k.insertText('🌿');await check(merged.replace('Dawn','Dawn🌿'),8);
  await visit(9,8);await visit(29,28);
  await k.press('Meta+z');await check(merged,6);
});
console.log('After a disk seek the first ordered marker belongs to its original page and row, even when another list looks identical');
