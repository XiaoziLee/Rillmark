import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.evaluate(async()=>{
    const rows=Array.from({length:64*42},(_,i)=>('Row '+i+' ').padEnd(1022,'x')+'\n\n');
    await webOpen(new File(rows,'跨区.md'));
    await flow.jump({page:20,offset:4});
  });
  assert.equal(await f.evaluate(el=>el.selectionStart),4);
  const jump=async end=>{
    await p.evaluate(end=>{scrollPane.scrollTop=end?scrollPane.scrollHeight:0},end);
    await p.waitForFunction(end=>end?flow.store.pieces.at(-1).page===41:flow.store.pieces[0].page===0,end);
  };
  const click=async index=>{
    const target=q('#paper p').filter({hasText:'Row '+index+' '}).first();
    await target.click({modifiers:['Shift'],position:{x:1,y:9}});
    return p.evaluate(()=>streamSelection.current?.span);
  };
  await jump(true);
  assert.equal(await f.count(),0);
  const anchor={page:20,offset:4};
  assert.deepEqual(await click(2687),{start:anchor,end:{page:41,offset:63*1024},direction:'forward'});
  assert.ok(await q('#paper .span-selected').count()>0);
  assert.ok(await p.evaluate(()=>state.text.length<=3*65536&&!dirty));
  await jump(false);
  assert.equal(await q('#paper .span-selected').count(),0);
  assert.deepEqual(await click(1),{start:{page:0,offset:1024},end:anchor,direction:'backward'});
  assert.ok(await q('#paper .span-selected').count()>0);
  await k.press('ArrowRight');
  await p.waitForFunction(()=>active?.field&&flow.cursor().page===20);
  assert.deepEqual(await p.evaluate(()=>flow.cursor()),anchor);
  assert.equal(await q('#stream-selection').count(),0);
  // A different document cannot inherit the previous anchor.
  await jump(true);
  await p.evaluate(()=>loadFile({name:'小稿.md',text:'正文'}));
  assert.equal(await q('#paper .span-selected').count(),0);
  assert.equal(await p.evaluate(()=>!!streamSelection.current),false);
});
