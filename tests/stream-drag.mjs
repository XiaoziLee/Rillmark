import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const mouse=p.mouse;
  await p.evaluate(async()=>{
    const rows=Array.from({length:64*42},(_,i)=>('Row '+i+' ').padEnd(1022,'x')+'\n\n');
    await webOpen(new File(rows,'拖选.md'));
    await flow.jump({page:20,offset:63*1024},undefined,false);
  });
  const target=q('#paper p').filter({hasText:'Row 1343 '}).first();
  const origin=await target.boundingBox();
  const view=await q('#scroll').boundingBox();
  const x=origin.x+5,y=origin.y+12;
  await mouse.move(x,y);
  await mouse.down();
  await mouse.move(x+60,y,{steps:4});
  assert.equal(await p.evaluate(()=>!!streamSelection.current),false,'one paragraph keeps native selection');
  const top=await p.evaluate(()=>scrollPane.scrollTop);
  await mouse.move(x+16,view.y+view.height+12,{steps:5});
  await p.waitForFunction(y=>scrollPane.scrollTop>y+130&&streamSelection.current?.focus.page>=21,top);
  // Simulate a long wheel fling with the pointer still over the edge.
  await p.evaluate(()=>{scrollPane.scrollTop=scrollPane.scrollHeight});
  await p.waitForFunction(()=>streamSelection.current?.focus.page===41);
  await mouse.up();
  await p.waitForFunction(()=>streamSelection.current?.data);
  assert.ok(await p.evaluate(()=>{
    const current=streamSelection.current;
    return current.anchor.page===20&&current.focus.page===41&&current.focus.offset===65536&&
      current.data.text.endsWith('\n\n')&&current.data.text.length>1100000&&
      flow.store.pieces[0].page>20&&!paper.classList.contains('stream-picking');
  }));
  await k.press('ArrowLeft');
  await p.waitForFunction(()=>active?.field&&flow.cursor().page===20);
  const box=await f.boundingBox();
  await mouse.move(box.x+45,box.y+15);
  await mouse.down();
  await mouse.move(box.x+45,view.y-10,{steps:5});
  await p.waitForFunction(()=>streamSelection.current?.span.direction==='backward');
  await k.press('Escape');
  await mouse.up();
  assert.ok(await p.evaluate(()=>!streamSelection.current&&!paper.classList.contains('stream-picking')&&!dirty));
});
