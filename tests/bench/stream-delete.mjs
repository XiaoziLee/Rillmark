import assert from 'node:assert/strict';

// The modifier and joiner are on page 16, their base on 15. The distant
// endpoint sits before a combining accent and a CRLF. No user file is used.
export async function deleteSave(exercise){
  const page=65536,fill=bytes=>{
    const line='a'.repeat(508)+'\r\n\r\n';
    return line.repeat(Math.floor(bytes/512))+'b'.repeat(bytes%512);
  };
  const mark='🏽‍💻',end='末端',suffix='右侧\r尾🌿\n\n'+fill(30*page);
  const lead='\ufeff'+fill(16*page-Buffer.byteLength('\ufeff左👩'))+'左';
  const selected='选自'+fill(6*page-Buffer.byteLength(mark+'选自'))+end;
  const source=lead+'👩'+mark+selected+'e\u0301\r\n'+suffix;
  const expected=lead+'汉🌱'+suffix;
  await exercise(source,async({p,open,key,disk,check,delayRead,save})=>{
    await p.waitForFunction(()=>state.large&&!pageBusy&&!flow.reading);
    await delayRead(16,()=>p.evaluate(({a,b})=>{
      streamSelection.select({page:22,offset:b},{page:16,offset:a});
    },{a:mark.length,b:end.length}),async()=>{
      await key.type('A');
      for(const button of ['Backspace','Backspace','Delete','Delete'])await key.press(button);
      await key.insertText('汉🌱');
      await key.press('Control+s');
      assert.ok(await p.evaluate(()=>streamInput.pending&&!dirty&&!pendingSave));
      await disk(source);
    });
    await p.waitForFunction(()=>documentId>1&&!streamInput.pending&&!pageBusy&&!flow.reading&&!pendingSave);
    await check(expected,expected);await disk(expected);
    await key.press('Control+z');
    await p.waitForFunction(()=>dirty&&!pageBusy&&!flow.reading&&!!streamSelection.current?.data);
    await check(expected,source);await disk(expected);
    assert.ok(await p.evaluate(text=>streamSelection.current.span.direction==='backward'&&
      streamSelection.current.data.text===text,selected.replaceAll('\r\n','\n')));
    await key.press('Control+y');
    await p.waitForFunction(()=>!dirty&&!pageBusy&&!flow.reading&&!streamSelection.current&&
      active?.field===document.activeElement);
    await check(expected,expected);await disk(expected);
    // The replacement itself straddles the new boundary. A later key must
    // follow the emoji, not the diff on the preceding page.
    await key.insertText('续');
    const continued=lead+'汉🌱续'+suffix;
    await check(expected,continued);
    await save('liveSavePages');await disk(continued);
    await open();await check(continued,continued);await disk(continued);
  });
}
