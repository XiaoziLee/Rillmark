import assert from 'node:assert/strict';

// Keep the whole line identical past both page edges. Saving after typing
// two x's leaves the page containing the caret byte-for-byte unchanged.
export async function repeatSave(exercise){
  const page=16,source='\ufeff'+'x'.repeat(45*65536);
  for(const raw of [true,false])await exercise(source,async({p,key,disk,check,save,open,history})=>{
    await p.waitForFunction(()=>state.large&&!pageBusy&&!flow.reading);
    await p.evaluate(async({page,raw})=>{
      state.raw=raw;
      await flow.jump({page,offset:345});
      // Only the first failure is simulated. The retry, save and reopen use
      // the Rust adapter's real temporary file and atomic replacement.
      const original=window.ipc.postMessage;
      window.ipc.postMessage=s=>{
        const m=JSON.parse(s);
        if(m.op!=='liveSavePages')return original(s);
        window.ipc.postMessage=original;
        window.refused=true;
        queueMicrotask(()=>rillNative({type:'liveSave',status:'failed',id:m.id,
          documentId:m.documentId,message:'测试拒写'}));
      };
    },{page,raw});
    async function caret(offset){
      await p.waitForFunction(()=>!!active?.field&&!flow.reading&&!pageBusy);
      assert.deepEqual(await p.evaluate(()=>flow.cursor()),{page,offset});
    }
    const updated=source+'xx';
    await caret(345);await key.type('xx');await caret(347);
    await check(source,updated);
    await key.press('Control+s');await p.waitForFunction(()=>window.refused&&!pendingSave);
    await check(source,updated);await disk(source);
    await history();await caret(345);await check(source,source);
    await history(true);await caret(347);await check(source,updated);
    await save('liveSavePages');await disk(updated);await check(updated,updated);await caret(347);
    await history();await caret(345);await check(updated,source);await disk(updated);
    await history(true);await caret(347);await check(updated,updated);
    // The saved file is indistinguishable at every possible insertion
    // point until we type a distinct token. Verify the actual byte offset.
    const at=1+page*65536-3+347;
    const marked=updated.slice(0,at)+'证😀'+updated.slice(at);
    await key.insertText('证😀');await check(updated,marked);
    await save('liveSavePages');await disk(marked);await caret(350);
    await history();await caret(347);await check(marked,updated);
    // The older change now lives entirely on the page after the caret.
    // Undo it through both saved generations, not just the latest edit.
    await history();await caret(345);await check(marked,source);await disk(marked);
    await history(true);await caret(347);await check(marked,updated);
    await history(true);await caret(350);await check(marked,marked);
    await open();await disk(marked);await check(marked,marked);
  });

  // Six identical characters cross a 64 KiB anchor. A short replacement
  // moves the new caret one page left. The emoji starts exactly at the
  // boundary after 证 and straddles it when inserted alone. Both end at
  // UTF-16 offset two on the following page.
  for(const value of ['证😀','😀','x',''])await exercise(source,async({p,key,disk,check,save,open})=>{
    await p.waitForFunction(()=>state.large&&!pageBusy&&!flow.reading);
    await p.evaluate(async()=>{
      const start={page:15,offset:65533};
      await flow.jump(start);
      streamSelection.select({page:16,offset:3},start);
    });
    async function selected(){
      await p.waitForFunction(()=>!flow.reading&&!pageBusy&&!streamSelection.current?.formatting&&
        (!!streamSelection.current?.data||!!active?.field));
      assert.deepEqual(await p.evaluate(()=>[streamSelection.current?.span.start,
        streamSelection.current?.span.direction,streamSelection.current?.data?.text]),
        [{page:15,offset:65533},'backward','xxxxxx']);
    }
    async function cursor(expected){
      await p.waitForFunction(()=>!!active?.field&&!flow.reading&&!pageBusy);
      assert.deepEqual(await p.evaluate(()=>flow.cursor()),expected);
    }
    await selected();
    await key.press('Control+b');await selected();
    assert.match(await p.locator('#toast').textContent(),/无法确认完整段落/);
    await check(source,source);
    const at=1+page*65536-3-3;
    const updated=source.slice(0,at)+value+source.slice(at+6);
    if(value)await key.insertText(value);
    else await key.press('Backspace');
    await cursor({page:16,offset:0});await check(source,updated);
    await key.press('Control+z');await selected();await check(source,source);
    await key.press('Control+y');await cursor({page:16,offset:0});await check(source,updated);
    const saved=value.endsWith('😀')?{page:16,offset:2}:{page:15,offset:65533+value.length};
    await save('liveSavePages');await cursor(saved);await disk(updated);
    if(value.endsWith('😀'))assert.deepEqual(
      await p.evaluate(async()=>{
        const [entry]=await flow.store.fetch(16,1);
        return [entry.page,entry.offset,entry.text.startsWith('😀')];
      }),
      [16,16*65536-(value==='😀'?3:0),true]);
    await key.press('Control+z');await selected();await check(updated,source);
    await key.press('Control+y');await cursor(saved);await check(updated,updated);
    const marked=source.slice(0,at)+value+'书🌿'+source.slice(at+6);
    await key.insertText('书🌿');await check(updated,marked);
    await save('liveSavePages');await open();await disk(marked);await check(marked,marked);
  });
}
