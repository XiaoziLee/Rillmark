import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.evaluate(async()=>{
    const first='原文'.padEnd(65532,'x'),last='z'.repeat(65534)+'\n\n';
    const prefix=new TextEncoder().encode(first);
    if(prefix.byteLength!==PAGE)throw Error('错误的边界');
    const tail='下一段\n\n'+'正文\n\n'.repeat(240000);
    await webOpen(new File([prefix,'a'.repeat(19*PAGE),last,tail],'只留首尾.md'));
    streamSelection.select({page:0,offset:2},{page:20,offset:65534});
  });
  await p.waitForFunction(()=>streamSelection.current?.data);
  await k.press('Delete');
  await p.waitForFunction(()=>state.text.startsWith('原文\n\n下一段')&&!!active?.field);
  assert.deepEqual(await p.evaluate(()=>flow.cursor()),{page:20,offset:0});
  assert.equal(await q('#paper p').filter({hasText:'下一段'}).count(),1);
  await k.insertText('😀');
  await k.press('Control+z');
  await p.waitForFunction(()=>state.text.startsWith('原文\n\n下一段'));
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&streamSelection.current?.data);
  assert.equal(await p.evaluate(()=>streamSelection.current.span.direction),'forward');
  await k.press('Control+Shift+z');
  await p.waitForFunction(()=>state.text.startsWith('原文\n\n下一段')&&!!active?.field);
  assert.ok(await p.evaluate(()=>state.text.length<4*PAGE));
});
