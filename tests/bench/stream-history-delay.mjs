import assert from 'node:assert/strict';

// A single replacement changes two distant paragraphs. A real Rust read
// of the first window is held until saving the second window has finished.
export async function delayedReplay(exercise){
  const page=n=>{
    const prefix=(n?'':'\ufeff')+'P'+String(n).padStart(2,'0')+'-'+(n===2||n===41?'ORIG':'base')+'\r\n\r\n';
    const row='s'.repeat(124)+'\r\n\r\n';
    return prefix+'x'.repeat(126-Buffer.byteLength(prefix))+'\n\n'+row.repeat(511);
  };
  const source=Array.from({length:50},(_,i)=>page(i)).join('')+'末尾\r无尾换行🌿';
  const replaced=source.replaceAll('ORIG','改🌿');
  for(const redo of [false,true])await exercise(source,async({p,key,open,check,disk,history,save,delayRead})=>{
    await p.waitForFunction(()=>!!flow.store&&!flow.reading&&!pageBusy);
    await p.evaluate(()=>flow.jump({page:2,offset:0}));
    await key.press('Control+f');
    await p.locator('#page-search input[type=search]').fill('ORIG');
    await p.locator('#page-search input[type=text]').fill('改🌿');
    await p.locator('#page-replace-all').click();
    await p.waitForFunction(()=>$('#page-search output')?.textContent.includes('已替换 2 处'));
    await key.press('Escape');
    await check(source,replaced);
    if(redo){await history();await check(source,source)}
    const before=redo?'P41-ORIG':'P41-改🌿';
    const after=redo?'P41-改🌿':'P41-ORIG';
    const replayed=redo?replaced:source;
    const edited=replayed.replace(after,after+'甲💡');
    await p.evaluate(async()=>{
      // Evict the original editor window even if a parallel index lookup
      // happened to leave it cached. Only read public document ranges.
      await flow.store.fetch(22,14);
      await flow.jump({page:41,offset:0},undefined,false);
    });
    const line=p.locator('.flow-run p').filter({hasText:before});
    await line.waitFor();
    await p.locator('#scroll').hover();
    const old=await p.evaluate(()=>scrollPane.scrollTop);
    await p.mouse.wheel(0,120);
    await p.waitForFunction(y=>scrollPane.scrollTop!==y,old);
    await line.click();
    await p.evaluate(offset=>active.field.setSelectionRange(offset,offset),before.length);
    const generation=await p.evaluate(()=>documentId);
    await delayRead(1,()=>key.press(redo?'Control+y':'Control+z'),async()=>{
      assert.equal(await p.evaluate(()=>active.field.value),after);
      await check(source,replayed);
      await key.insertText('甲💡');
      await check(source,edited);await disk(source);
      await key.press('Control+s');
      await p.waitForFunction(id=>documentId>id&&!pendingSave&&!pageBusy,generation);
      await disk(edited);await check(edited,edited);
    });
    await p.waitForFunction(()=>!pageBusy&&!flow.reading&&!!active?.field);
    assert.equal(await p.evaluate(()=>active.field.value),after+'甲💡');
    await history();await check(edited,replayed);await disk(edited);
    if(redo){
      await history();await check(edited,source);
      await history(true);await check(edited,replaced);
    }
    await history(true);await check(edited,edited);
    // Save again after walking the restored stack, then reopen from disk.
    await key.insertText('乙');
    const final=edited.replace('甲💡','甲💡乙');
    await check(edited,final);
    await save('liveSavePages');await disk(final);
    await open();await check(final,final);await disk(final);
  });
}
