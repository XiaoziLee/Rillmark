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
}
