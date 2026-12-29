import assert from 'node:assert/strict';

// Save from outside the edit so no page-of-focus anchor can position the
// redo cursor. The replacement starts four bytes before a new page.
export async function redoSeam(exercise){
  const page=65536,fill=bytes=>('x'.repeat(508)+'\r\n\r\n').repeat(Math.floor(bytes/512))+'z'.repeat(bytes%512);
  const lead='\ufeff开头\r\n\r\n',left=lead+fill(16*page-Buffer.byteLength(lead+'左')-4)+'左';
  const selected='旧A'+fill(6*page)+'段尾',right='右\r末页\n\n'+fill(28*page);
  const source=left+selected+right,edited=left+'汉🌱'+right;
  await exercise(source,async({p,open,key,disk,check,save})=>{
    await p.waitForFunction(()=>state.large&&!pageBusy&&!flow.reading);
    await p.evaluate(async()=>{
      const [first]=await flow.store.fetch(15,1);
      const offset=pagePlain(first.text,15).indexOf('旧A');
      if(offset<0)throw Error('missing fixture');
      streamSelection.select({page:22,offset:2},{page:15,offset});
    });
    await p.waitForFunction(()=>!!streamSelection.current?.data&&!flow.reading);
    await key.insertText('汉🌱');
    await p.waitForFunction(()=>dirty&&!flow.reading);
    await check(source,edited);
    await p.evaluate(()=>flow.jump({page:0,offset:1}));
    await save('liveSavePages');
    await disk(edited);
    await key.press('Control+z');
    await p.waitForFunction(()=>dirty&&!pageBusy&&!flow.reading&&!!streamSelection.current?.data);
    assert.ok(await p.evaluate(text=>streamSelection.current.data.text===text,selected.replaceAll('\r\n','\n')));
    await check(edited,source);
    await key.press('Control+y');
    await p.waitForFunction(()=>!dirty&&!pageBusy&&!flow.reading&&active?.field===document.activeElement);
    await key.insertText('续');
    const continued=left+'汉🌱续'+right;
    await check(edited,continued);
    await save('liveSavePages');await disk(continued);
    await open();await check(continued,continued);
  });
}
