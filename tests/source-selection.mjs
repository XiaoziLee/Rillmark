import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  const text='首段\n\n甲😀 **中文**\n\n下一段\n\n尾段';
  await p.evaluate(text=>loadFile({name:'段落.md',text}),text);
  const toggle=()=>k.press('Control+/');
  const read=()=>f.evaluate(el=>[el.value.slice(el.selectionStart,el.selectionEnd),el.selectionDirection]);
  await q('#paper strong').click();
  await f.evaluate(el=>el.setSelectionRange(6,8,'backward'));
  await toggle();assert.deepEqual(await read(),['中文','backward']);
  await toggle();assert.deepEqual(await read(),['中文','backward']);
  await toggle();
  await f.evaluate(el=>el.setSelectionRange(el.value.indexOf('甲'),el.value.indexOf('段\n\n尾')+1,'backward'));
  const before=await read();assert.ok(before[0].includes('\n\n'));
  await toggle();assert.deepEqual(await read(),before);
  await k.insertText('换掉选区');
  assert.equal(await p.evaluate(()=>state.text),text.replace(before[0],'换掉选区'));
  await k.press('Control+z');assert.equal(await p.evaluate(()=>state.text),text);
  await p.evaluate(async()=>{
    await webOpen(new File(['跨区 🌌\n\n'.repeat(230000)],'长文.md'));
    streamSelection.select({page:18,offset:2},{page:0,offset:0});
  });
  await p.waitForFunction(()=>!!streamSelection.current?.data);
  const check=()=>p.evaluate(()=>[streamSelection.current.span,streamSelection.current.data.text.length,dirty]);
  const selection=await check();
  for(let i=0;i<2;i++){
    await toggle();assert.deepEqual(await check(),selection);
    assert.equal(await p.evaluate(()=>state.raw),i===0);
  }
});
