import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k)=>{
  const ranges=await p.evaluate(()=>{
    const keep=streamWindow.retain;
    return [keep([4,3],4,6),keep([4,3],3,4),keep([4,3],6,7),keep([4,3],1,20)];
  });
  assert.deepEqual(ranges,[[4,3],[3,4],[4,4],null]);
  // A save remaps previously adjacent edits. Page 2 is still nonempty,
  // but fits on one line. The viewport's middle points beyond page 2.
  await p.evaluate(async()=>{
    const full=('x'.repeat(510)+'\n\n').repeat(128);
    const second=full.slice(0,-9)+'VISIBLE\n\n';
    await webOpen(new File([full,second,full.repeat(36)],'边界.md'));
    const [entry]=await flow.store.fetch(2,1);
    pageEdits.set(2,{...entry,original:entry.text,text:'短\n\n'});
    await flow.jump({page:1,offset:PAGE-2});
  });
  await p.waitForFunction(()=>!flow.reading&&flow.store.pieces.some(p=>p.page===3));
  const caret=()=>p.evaluate(()=>[!!active?.field&&active.field===document.activeElement,flow.cursor()]);
  assert.deepEqual(await caret(),[true,{page:1,offset:65534}]);
  await k.insertText('🌱');
  assert.ok(await p.evaluate(()=>pageEdits.get(1)?.text.endsWith('VISIBLE🌱\n\n')&&pageEdits.get(2).text==='短\n\n'));
  await k.press('Control+z');
  await p.waitForFunction(()=>!flow.reading&&!pageEdits.has(1));
  assert.deepEqual(await caret(),[true,{page:1,offset:65534}]);
  await k.press('Control+y');
  await p.waitForFunction(()=>!flow.reading&&pageEdits.has(1));
  assert.deepEqual(await caret(),[true,{page:1,offset:65536}]);
});
console.log('Visible caret survives prefetch across a shortened neighbour before typing, undo and redo');
