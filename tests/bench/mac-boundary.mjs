// RILLMARK_MAC_WORD_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';

export async function macBoundary(exercise){
  const leading='x\n\n'.repeat(21842)+'alpha ';
  const word='boundary',rest=' omega\r\nnext line\r\n\r\n'+'normal text\n\n'.repeat(180000);
  const source=leading+word+rest;
  assert.equal(Buffer.byteLength(leading)+4,65536);
  for(const interrupt of [false,true]){
    await exercise(source,async({p,key,delayRead,check,history,save,disk,open})=>{
      await delayRead(1,async()=>{
        // Ask for the word before scrolling can prefetch its second half.
        // The native reply is held until we check the partially loaded field.
        const input=await p.evaluate(at=>{
          draw(at);
          const el=active.field;
          const handled=!el.dispatchEvent(new KeyboardEvent('keydown',
            {key:'d',code:'KeyD',metaKey:true,bubbles:true,cancelable:true}));
          return [handled,el.value,el.selectionStart,el.selectionEnd];
        },leading.length+2);
        assert.deepEqual(input,[true,'alpha boun',8,8]);
      },async()=>{
        assert.ok(await p.evaluate(()=>flow.reading&&!dirty&&active.field===document.activeElement));
        if(interrupt)await key.insertText('新');
      });
      await p.waitForFunction(()=>!flow.reading);
      const selected=()=>p.evaluate(()=>active.field.value.slice(...selection()));
      if(interrupt){
        const newer=leading+'bo新undary'+rest;
        assert.equal(await selected(),'');
        await check(source,newer);await save('liveSavePages');await disk(newer);
        await open();await disk(newer);return;
      }
      assert.equal(await selected(),word);
      await key.press('Backspace');
      const deleted=leading+rest;
      await check(source,deleted);
      assert.equal(await p.evaluate(()=>pageEdits.size),2);
      await history();await check(source,source);assert.equal(await selected(),word);
      await history(true);await check(source,deleted);
      await save('liveSavePages');await disk(deleted);
      await open();await disk(deleted);
    });
  }
}
