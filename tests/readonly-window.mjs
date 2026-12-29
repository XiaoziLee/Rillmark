import {test} from './browser.mjs';
import assert from 'node:assert/strict';

// Every 64 KiB page has identical line layout but a distinct page label.
// The two caret targets therefore have equal local UTF-16 offsets.
await test(async(p,k,f,q)=>{
  await p.evaluate(async()=>{
    const sections=Array.from({length:42},(_,i)=>('p'+String(i).padStart(2,'0')+' '+'x'.repeat(58)+'\n\n').repeat(1024));
    await webOpen(new File(sections,'不同区段.md'));
  });
  const toggle=async()=>{await q('#view').click();await q('#readonly-mode').click()};
  const locate=async(page,edit)=>p.evaluate(async({page,edit})=>{
    const from={page,offset:4},to={page,offset:edit?12:4};
    await flow.jump(from,to,edit);
    return state.caret;
  },{page,edit});
  const pos=()=>p.evaluate(()=>[flow.cursor(),flow.cursor(true)]);
  const ranged=await locate(5,true);
  await p.waitForFunction(()=>!!active?.field&&!flow.reading);
  assert.deepEqual(await pos(),[{page:5,offset:4},{page:5,offset:12}]);
  await toggle();await toggle();
  assert.deepEqual(await pos(),[{page:5,offset:4},{page:5,offset:12}]);
  await toggle();
  const next=await locate(32,false);
  assert.equal(next,ranged,'the test must exercise a local offset collision');
  await toggle();
  await p.waitForFunction(()=>!!active?.field&&!flow.reading);
  assert.deepEqual(await pos(),[{page:32,offset:4},{page:32,offset:4}]);
  await k.insertText('新字');
  const record=await p.evaluate(()=>[...pageEdits.values()].map(e=>[e.page,e.text.slice(0,15),e.text.length]));
  assert.deepEqual(record,[[32,'p32 新字'+'x'.repeat(9),65538]]);
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!pageEdits.size);
  console.log('Unlock keeps the selected range only in the same file window; a distant equal local offset cannot overwrite text');
});
