import assert from 'node:assert/strict';

// RILLMARK_IMAGE_HEADER_ONLY=1. Keep the caret and the YAML in separate
// windows at commit time. Verify the saved header independently of patches.
export async function imageHeaderSave(exercise){
  const prefix='\ufeff---\r\ntypora-root-url: ./旧站\r\ntypora-copy-images-to: ./配图\r\n---\r\n\r\n';
  const source=prefix+('x'.repeat(508)+'\r\n\r\n').repeat(40*128)+'末行🌙\r\n';
  const snapshot=source.replace('旧站','新站').replace('末行','远端');
  const late=snapshot.replace('远端','续写');
  await exercise(source,async({p,edit,save,history,disk,check,open})=>{
    await p.waitForFunction(()=>state.large&&!pageBusy&&!flow.reading);
    await p.evaluate(()=>{copyOnInsert=true;absoluteOnInsert=true;});
    const assertRoot=async(root,far=false)=>{
      assert.deepEqual(await p.evaluate(()=>[currentImageRoot(),imageCopyFolder(),absoluteCopyRequested()]),
        ['./'+root,'配图',false]);
      if(far)assert.ok(await p.evaluate(()=>fileInfo.offset>30*65536&&fileInfo.imageHeader.length<180));
    };
    await assertRoot('旧站');
    await edit(0,'旧站','新站');await edit(40,'末行','远端');
    await check(source,snapshot);await assertRoot('新站');
    await save('liveSavePages',()=>edit(40,'远端','续写'));
    await disk(snapshot);await check(snapshot,late);await assertRoot('新站',true);
    await history();await check(snapshot,snapshot);await assertRoot('新站',true);
    await history(true);await check(snapshot,late);
    await save('liveSavePages');await disk(late);await check(late,late);await assertRoot('新站',true);
    await open();await disk(late);await assertRoot('新站');
  });
}
