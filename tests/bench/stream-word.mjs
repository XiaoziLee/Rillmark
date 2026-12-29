import assert from 'node:assert/strict';

export async function wordSave(exercise){
  const page=65536,fill=bytes=>('x'.repeat(508)+'\r\n\r\n').repeat(Math.floor(bytes/512))+'z'.repeat(bytes%512);
  const lead='\ufeff起点\r\n\r\n';
  const left=lead+fill(16*page-Buffer.byteLength(lead+'左 tok'))+'左 ';
  const selected='开'+fill(6*page-Buffer.byteLength('en开'))+'收尾';
  const right=' 右\r尾🌿\n\n'+fill(28*page);
  const source=left+'token'+selected+'across'+right;
  const expected=left+'keep 中文'+right;
  await exercise(source,async({p,key,open,disk,check,delayRead})=>{
    await p.waitForFunction(()=>state.large&&!pageBusy&&!flow.reading);
    await delayRead(16,()=>p.evaluate(()=>{
      streamSelection.select({page:22,offset:2},{page:16,offset:2});
    }),async()=>{
      await key.press('Backspace'); // just the initial selected range
      await key.press('Control+Backspace'); // tok|en straddles 64 KiB
      await key.press('Alt+Delete');
      await key.type('keep temp');
      await key.press('Control+s');
      await key.press('Alt+Backspace');await key.insertText('中文');
      assert.ok(await p.evaluate(()=>streamInput.pending&&!pendingSave&&!dirty));
      await disk(source);
    });
    await p.waitForFunction(()=>documentId>1&&!pendingSave&&!pageBusy&&!flow.reading);
    await check(expected,expected);await disk(expected);
    await key.press('Control+z');
    await p.waitForFunction(()=>dirty&&!pageBusy&&!flow.reading&&!!streamSelection.current?.data);
    assert.ok(await p.evaluate(text=>streamSelection.current.span.direction==='backward'&&
      streamSelection.current.data.text===text,selected.replaceAll('\r\n','\n')));
    await check(expected,source);await disk(expected);
    await key.press('Control+y');
    await p.waitForFunction(()=>!dirty&&!pageBusy&&!flow.reading&&!streamSelection.current);
    await check(expected,expected);await disk(expected);
    await open();await check(expected,expected);await disk(expected);
  });
}
