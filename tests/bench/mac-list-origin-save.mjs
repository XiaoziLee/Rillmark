// RILLMARK_MAC_ORIGIN_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';

export async function listOriginSave(exercise){
  const left='> Entry',tail='\n\n'+('航'.repeat(120)+' 🌊\r\n\r\n').repeat(7000);
  const original='\ufeff'+left+'\n\n8. Pine\n9. Oak\n10. Fir'+tail;
  const merged='\ufeff'+left+'Pine\n\n9. Oak\n10. Fir'+tail;
  const late=merged.replace('Entry','Entry🌊');
  await exercise(original,async({p,key,disk,check,history,save,open})=>{
    async function list(number,label){
      await p.waitForFunction(()=>!flow.reading&&!pageBusy&&!paper.hasAttribute('data-context-pending')&&paper.querySelector('ol li'));
      assert.deepEqual(await p.evaluate(()=>{
        const ol=paper.querySelector('ol');
        return [ol.start,ol.firstElementChild.textContent.trim()];
      }),[number,label]);
    }
    await p.evaluate(offset=>flow.jump({page:0,offset}),left.length);
    await list(8,'Pine');
    await key.press('Delete');
    await check(original,merged);await list(8,'Oak');
    await save('liveSavePages',async()=>{
      await key.insertText('🌊');await check(original,late);await list(8,'Oak');
    });
    await disk(merged);await check(merged,late);await list(8,'Oak');
    await history();await check(merged,merged);await list(8,'Oak');
    await history();await check(merged,original);await list(8,'Pine');
    await history(true);await check(merged,merged);await list(8,'Oak');
    await history(true);await check(merged,late);await list(8,'Oak');
    await save('liveSavePages');await disk(late);await check(late,late);await list(8,'Oak');
    await history();await check(late,merged);await list(8,'Oak');
    await history(true);await check(late,late);await list(8,'Oak');
    const split=late.replace('9. Oak\n10. Fir','8. Oak\n9. \n10. Fir');
    await p.evaluate(()=>draw(state.text.indexOf('Oak')+3));
    await key.press('Enter');await check(late,split);
    await history();await check(late,late);await list(8,'Oak');
    // A genuine reopen has no presentation history. The source wins.
    await open();await disk(late);await check(late,late);await list(9,'Oak');
  });

  // Shrink an earlier page so that the old page starts just before a
  // new boundary. Typing during the copy then creates a late patch
  // larger than one disk page. A second save must split it again.
  const page=14;
  const pad='Opening text'.padEnd(508,'x')+'\r\n\r\n'+('x'.repeat(508)+'\r\n\r\n').repeat(128*page-1);
  assert.equal(Buffer.byteLength(pad),page*65536);
  const region='Far away 🌿\r\n\r\n';
  const first=pad+region+original.slice(1),short=first.replace('Opening text','A');
  const saved=pad.replace('Opening text','A')+region+merged.slice(1);
  const current=saved.replace('Entry','Entry🌊');
  await exercise(first,async({p,key,edit,disk,check,history,save})=>{
    const visible=async()=>{
      await p.waitForFunction(()=>!flow.reading&&!paper.hasAttribute('data-context-pending')&&paper.querySelector('ol'));
      assert.deepEqual(await p.evaluate(()=>{
        const ol=paper.querySelector('ol');
        return [ol.start,ol.firstElementChild.textContent.trim()];
      }),[8,'Oak']);
    };
    await edit(0,'Opening text','A');await check(first,short);
    const offset=region.replaceAll('\r','').length+left.length;
    await p.evaluate(({page,offset})=>flow.jump({page,offset}),{page,offset});
    await p.waitForFunction(()=>!paper.hasAttribute('data-context-pending')&&active?.block.kind==='quote');
    await key.press('Delete');await check(first,saved);await visible();
    await save('liveSavePages',()=>key.insertText('🌊'));
    await disk(saved);await check(saved,current);await visible();
    assert.equal(await p.evaluate(()=>flow.cursor().page),page-1);
    await save('liveSavePages');await disk(current);await check(current,current);await visible();
    assert.equal(await p.evaluate(()=>flow.cursor().page),page);
    await history();await check(current,saved);await visible();
    await history();await check(current,short);
    await history(true);await check(current,saved);await visible();
    await history(true);await check(current,current);await visible();
    await disk(current);
  });
}
