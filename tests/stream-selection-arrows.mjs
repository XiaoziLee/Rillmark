import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k)=>{
  p.setDefaultTimeout(12000);
  await p.evaluate(async()=>{
    const encoder=new TextEncoder();
    const prefix='x'.repeat(4095)+'Q👩🏽‍💻XY';
    const first=prefix+'x'.repeat(PAGE-encoder.encode(prefix).length);
    const next='e\u0301Z';
    const more=next+'x'.repeat(5*PAGE-encoder.encode(next).length);
    await webOpen(new File([first,more,'YZ🌐'+'t'.repeat(2200000)],'跨段选择.md'));
    toggleSource();
    await flow.jump({page:1,offset:0});
    streamSelection.select({page:0,offset:4095},{page:0,offset:4096});
  });
  const selected=()=>p.evaluate(()=>streamSelection.current?.data?.text);
  await k.press('Shift+ArrowRight');
  assert.equal(await selected(),'Q👩🏽‍💻');
  await k.press('Shift+ArrowLeft');
  assert.equal(await selected(),'Q');
  await k.press('Shift+ArrowRight');
  await k.press('Backspace');
  assert.ok(await p.evaluate(()=>state.text.startsWith('x'.repeat(4095)+'XY')));
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!!streamSelection.current?.data);
  assert.equal(await selected(),'Q👩🏽‍💻');
  await k.press('Shift+ArrowLeft');await k.press('Shift+ArrowLeft');
  assert.deepEqual(await p.evaluate(()=>!streamSelection.current&&flow.cursor()),{page:0,offset:4095});

  // A following character can be in a different loaded page, while the
  // anchor still uses a valid end offset belonging to the preceding page.
  await p.evaluate(async()=>{
    await flow.jump({page:1,offset:0});
    streamSelection.select({page:0,offset:flow.store.pieces[0].plain.length},{page:1,offset:2});
  });
  assert.equal(await selected(),'e\u0301');
  await k.press('Shift+ArrowLeft');
  assert.deepEqual(await p.evaluate(()=>!streamSelection.current&&flow.cursor()),{page:1,offset:0});

  // Both ends of a selection may be outside the newly scrolled viewport.
  await p.evaluate(()=>streamSelection.select({page:6,offset:4},{page:6,offset:1}));
  await p.waitForFunction(()=>!!streamSelection.current?.data);
  assert.equal(await selected(),'Z🌐');
  await k.press('Shift+ArrowLeft');
  await p.waitForFunction(()=>streamSelection.current?.data?.text==='YZ🌐');
  assert.ok(await p.evaluate(()=>streamSelection.current.span.direction==='backward'&&
    flow.store.local(streamSelection.current.focus)!=null));
  await k.press('Shift+ArrowRight');
  assert.equal(await selected(),'Z🌐');
  await k.press('Shift+ArrowRight');
  assert.equal(await selected(),'🌐');
  await k.insertText('替换');
  assert.ok(await p.evaluate(()=>pageEdits.get(6).text.startsWith('YZ替换t')));
  await k.press('Control+z');
  await p.waitForFunction(()=>!dirty&&!!streamSelection.current?.data);
  assert.equal(await selected(),'🌐');
  assert.equal(await p.evaluate(()=>streamSelection.current.span.direction),'backward');
});
console.log('Shift extends or shrinks a cross-field selection after clicking, scrolling or undoing');
