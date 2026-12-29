import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(18000);
  await p.evaluate(()=>{
    // Model the system WebView that treated the preceding ASCII as part
    // of an emoji. Editing must not rely on this browser's segmentation.
    const proto=Object.getPrototypeOf(new Intl.Segmenter().segment(''));
    proto.containing=()=>({index:4095,segment:'x👩🏽‍💻'});
    const text='x'.repeat(4096)+'👩🏽‍💻'+'y'.repeat(4096);
    for(let n=4096;n<4103;n++){
      const [a,b]=graphemeAt(text,n);
      if(a!==4096||b!==4103)throw Error('wrong boundary '+a+'..'+b);
    }
    const joined='a'+'\u0301'.repeat(10000);
    const [a,b]=graphemeAt(joined,5000);
    if(a!==0||b!==joined.length)throw Error('clipped cluster');
  });
  const prefix='x'.repeat(4096),token='👩🏽‍💻',tail='y'.repeat(75000)+'\r\n\r\n'+'正文🌿\r\n\n'.repeat(200000);
  const file='\ufeff'+prefix+token+tail,removed='\ufeff'+prefix+tail;
  await p.evaluate(async text=>{await webOpen(new File([text],'复核.md'))},file);
  await k.press('Control+Home');await f.waitFor();await k.press('Control+/');
  await p.waitForFunction(()=>state.raw&&active?.field?.value.length===4096);
  await f.evaluate(el=>el.setSelectionRange(4096,4096));
  await q('#scroll').hover();
  for(let i=0;i<15;i++){
    const before=await p.evaluate(()=>scrollPane.scrollTop);
    await p.mouse.wheel(0,830);
    await p.waitForFunction(prev=>scrollPane.scrollTop>prev,before);
  }
  await p.waitForFunction(()=>active?.field===document.activeElement&&
    active.field.getBoundingClientRect().bottom<scrollPane.getBoundingClientRect().top&&
    blocks[blocks.indexOf(active.block)+1]?.start>active.end);
  async function verify(expected){
    const waiting=p.waitForEvent('download');
    await q('#save').click();
    const copy=await readFile(await (await waiting).path());
    assert.equal(copy.length,Buffer.byteLength(expected));
    assert.ok(copy.equals(Buffer.from(expected)));
  }
  await k.press('Delete');await p.waitForFunction(()=>dirty);
  await verify(removed);
  await k.press('Control+z');await p.waitForFunction(()=>!dirty);
  await verify(file);
  await k.press('Control+y');await p.waitForFunction(()=>dirty);
  await verify(removed);
  await k.press('Control+z');await p.waitForFunction(()=>!dirty);
  await p.evaluate(async()=>{await flow.jump({page:0,offset:4103})});
  await k.press('Backspace');await p.waitForFunction(()=>dirty);
  await verify(removed);
  await k.press('Control+z');await p.waitForFunction(()=>!dirty);
  await verify(file);
  console.log('Forward and backward deletion keep all surrounding bytes at a 4096-unit virtual seam');
});
