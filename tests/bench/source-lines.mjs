import assert from 'node:assert/strict';

// RILLMARK_LINES_ONLY=1. Read and write a real temporary document. Source
// labels must follow the new on-disk generation while the window is at EOF.
export async function sourceLinesSave(exercise){
  const count=28000;
  const source='\ufeff'+('草稿 🌏 '.padEnd(40,'字')+'\r\n').repeat(count)+'末行';
  const edited=source+'\r\n新增🌗';
  await exercise(source,async({p,key,disk,check,save,open,history})=>{
    await p.waitForFunction(()=>state.large&&!pageBusy&&!flow.reading);
    await key.press('Control+/');
    await key.press('Control+End');
    const at=async n=>{
      await p.waitForFunction(n=>state.raw&&!flow.reading&&!pageBusy&&
        document.querySelector('#source-lines .current')?.textContent===String(n),n);
      assert.equal(await p.evaluate(()=>flow.cursor().page===flow.store.total-1),true);
    };
    await at(count+1);
    await key.insertText('\n新增🌗');
    await at(count+2);await check(source,edited);await disk(source);
    await save('liveSavePages');await at(count+2);await disk(edited);await check(edited,edited);
    await history();await at(count+1);await check(edited,source);await disk(edited);
    await save('liveSavePages');await at(count+1);await disk(source);
    await history(true);await at(count+2);await check(source,edited);
    await save('liveSavePages');await at(count+2);await disk(edited);
    await open();await check(edited,edited);await disk(edited);
  });
}
