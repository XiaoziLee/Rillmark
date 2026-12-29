import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {pendingSelection,checkRestoredCount} from './support/pending-input.mjs';

await test(async(p,k,_f,q)=>{
  p.setDefaultTimeout(10000);
  const select=pendingSelection(p,q);
  for(const [keys,expected] of [
    [['Backspace','Backspace'],'前\r\n\r结尾'],
    [['Delete'],'前😀A\r结尾'],
    [['Delete','Backspace','Backspace','Delete'],'前结尾']
  ])for(const delayed of [false,true]){
    await select(true);
    if(!delayed){
      await p.evaluate(()=>release());
      await p.waitForFunction(()=>!!streamSelection.current?.data);
    }
    await k.type('A');
    if(!delayed)await p.waitForFunction(()=>dirty&&!!active?.field&&!flow.reading);
    for(const key of keys)await k.press(key);
    await k.press('Control+s');
    if(delayed){
      assert.ok(await p.evaluate(()=>streamInput.pending&&!dirty&&!downloads.length));
      await p.evaluate(()=>release());
    }
    await p.waitForFunction(()=>downloads.length===1);
    const bytes=await p.evaluate(async expected=>{
      const source='\ufeff'+expected+'\n\n'+'t'.repeat(2200000);
      const same=async blob=>new TextDecoder('utf-8',{ignoreBOM:true}).decode(await blob.arrayBuffer())===source;
      return await same(downloads[0])&&await same(patchedWebDocument(browserFile,sortedPatches()));
    },expected);
    assert.ok(bytes,JSON.stringify({keys,delayed}));
    if(!delayed)continue;
    await k.press('Control+z');
    await p.waitForFunction(()=>!dirty&&!!streamSelection.current?.data);
    assert.ok(await p.evaluate(()=>streamSelection.current.span.direction==='backward'&&exact(null)));
    await checkRestoredCount(p);
    await k.press('Control+y');
    await p.waitForFunction(()=>dirty&&!flow.reading);
    assert.ok(await p.evaluate(async()=>{
      const current=patchedWebDocument(browserFile,sortedPatches());
      return (await current.text())===(await downloads[0].text());
    }));
  }
  // A single oversized cluster or an out-of-budget key repeat must not
  // apply a prefix of the edit or release the save of that prefix.
  await select();
  await k.insertText('保留x'+'\u0301'.repeat(4096));await k.press('Backspace');
  await k.press('Control+s');await p.evaluate(()=>release());
  assert.equal(await q('#stream-input-recovery textarea').inputValue(),'保留');
  assert.ok(await p.evaluate(()=>!dirty&&!downloads.length&&exact(null)));
  await checkRestoredCount(p);

  await select();
  await k.type('A');await k.press('Control+s');
  await p.evaluate(()=>{
    const field=document.activeElement;
    for(let i=0;i<33;i++)field.dispatchEvent(new KeyboardEvent('keydown',
      {key:'Delete',bubbles:true,cancelable:true}));
    release();
  });
  assert.equal(await q('#stream-input-recovery textarea').inputValue(),'A');
  assert.ok(await p.evaluate(()=>!dirty&&!downloads.length&&exact(null)));
  await checkRestoredCount(p);
});
console.log('Queued Backspace and Delete match an already loaded selection across BOM, emoji and CRLF');
