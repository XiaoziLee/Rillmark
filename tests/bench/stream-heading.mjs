import assert from 'node:assert/strict';
import {source,formatted,selectHeading,line} from '../support/stream-heading.mjs';

// Run with RILLMARK_HEADING_ONLY=1 via history-threshold.mjs and document_io.
export async function headingSave(exercise){
  const updated=formatted(3);
  await exercise(source,async({p,open,key,disk,check,save})=>{
    const selection=async expected=>{
      await p.waitForFunction(()=>!!streamSelection.current?.data);
      assert.deepEqual(await p.evaluate(text=>{
        const item=streamSelection.current;
        return [item.span.direction,item.data.text===text];
      },expected),['backward',true]);
    };
    await p.waitForFunction(()=>state.large&&!pageBusy&&!flow.reading);
    await p.evaluate(selectHeading,false);
    await p.waitForFunction(()=>!!streamSelection.current?.data);
    await key.press('Control+3');
    await p.waitForFunction(()=>dirty&&!flow.reading&&!!streamSelection.current?.data);
    await check(source,updated);await disk(source);
    await key.press('Control+z');
    await p.waitForFunction(()=>!dirty&&!!streamSelection.current?.data);
    assert.equal(await p.evaluate(()=>streamSelection.current.span.direction),'backward');
    await check(source,source);
    await key.press('Control+y');await p.waitForFunction(()=>dirty&&!!streamSelection.current?.data);
    await check(source,updated);
    await save('liveSavePages');await disk(updated);await check(updated,updated);
    await key.press('Control+z');await p.waitForFunction(()=>dirty&&!pageBusy&&!flow.reading);
    await check(updated,source);await disk(updated);
    await selection('点\n'+line+'\n\n# 末');
    await key.press('Control+y');await p.waitForFunction(()=>!dirty&&!pageBusy&&!flow.reading);
    await selection('点\n### '+line+'\n\n### 末');
    await check(updated,updated);
    await open();await disk(updated);
  });
}
