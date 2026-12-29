import assert from 'node:assert/strict';

// Forty distinct 64 KiB ranges. The input and projected history for
// Replace All would each need 5 MiB, even for this four-byte substitution.
export async function stableHistory(exercise){
  const page=n=>{
    const prefix=(n?'':'\ufeff')+'P'+String(n).padStart(2,'0')+'-ORIG 🌿\r\n\r\n';
    return prefix+'x'.repeat(254-Buffer.byteLength(prefix))+'\n\n'+
      ('a'.repeat(252)+'\r\n\r\n').repeat(255);
  };
  const source=Array.from({length:40},(_,i)=>page(i)).join('')+'尾\r末行';
  const changed=source.replaceAll('ORIG','🌕');
  const late=changed.replace('P38-','P38-新稿');
  for(const during of [false,true])await exercise(source,async({p,key,open,edit,history,check,disk,save})=>{
    await p.waitForFunction(()=>!!flow.store&&!flow.reading&&!pageBusy);
    await key.press('Control+f');
    await p.locator('#page-search input[type=search]').fill('ORIG');
    await p.locator('#page-search input[type=text]').fill('🌕');
    await p.locator('#page-replace-all').click();
    await p.waitForFunction(()=>$('#page-search output')?.textContent.includes('已替换 40 处'));
    await key.press('Escape');
    await p.waitForFunction(()=>!flow.reading&&!pageBusy);
    await check(source,changed);
    await p.evaluate(()=>flow.jump({page:38,offset:0},undefined,true));
    await save('liveSavePages',during?()=>edit(38,'P38-','P38-新稿'):undefined);
    await disk(changed);
    await check(changed,during?late:changed);
    if(during){
      await history();
      await check(changed,changed);
    }
    await history();
    await check(changed,source);
    await disk(changed);
    if(during){
      await history(true);await check(changed,changed);
      await history(true);await check(changed,late);
      await save('liveSavePages');await disk(late);
      await open();await check(late,late);
    }else{
      await save('liveSavePages');
      await disk(source);await check(source,source);
      await history(true);
      await check(source,changed);await disk(source);
      await save('liveSavePages');
      await disk(changed);await open();await check(changed,changed);
    }
  });
}
