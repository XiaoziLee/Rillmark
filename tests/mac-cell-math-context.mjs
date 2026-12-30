import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCells} from './helpers/mac-cells.mjs';

await test(async(p,k,f,q)=>{
  const {open,cell,select}=await macCells(p,k,q);
  const body='**Morning** $\\sq{x}$ and $\\sq{y}$.';
  const values=()=>q('.mac-cell-sheet msup').allTextContents();
  await p.evaluate(()=>{state.inline=true});
  for(const n of [0,4100]){
    const doc='$$\\newcommand{\\sq}[1]{#1^2}$$\n\n'+'Memo.\n\n'.repeat(n)+
      '| Time | Forecast |\n| --- | --- |\n| 06:00 | '+body+' |\n';
    await p.evaluate(text=>loadFile({name:'Sky.md',text}),doc);
    await k.press('Meta+End');
    assert.deepEqual(await values(),['x2','y2']);
    assert.deepEqual(await q('.mac-grid-face msup').allTextContents(),['x2','y2']);
    await select(body.indexOf('y}'));
    await viewMode(p,true);
    assert.deepEqual(await values(),['x2']);
    await k.press('Delete');await k.insertText('z');
    await select(body.length);
    assert.equal(await p.evaluate(()=>serialized()),doc.replace('{y}','{z}'));
    await viewMode(p,false);
    assert.deepEqual(await values(),['x2','z2']);
    await k.press('Meta+z');await k.press('Meta+z');
    assert.equal(await p.evaluate(()=>serialized()),doc);
  }
  const check=await open('paged',body);
  assert.deepEqual(await values(),[]);
  // Simulate completion of an earlier page scan without redrawing the
  // active table, moving its native selection or editing its contents.
  await cell.evaluate(el=>{
    mathIndex(flow.store).sheets.set(0,[['\\newcommand{\\sq}[1]{#1^2}',true]]);
    macGridLive.mathChanged();
    window.priorCell=el;
  });
  assert.deepEqual(await values(),['x2','y2']);
  assert.equal(await cell.evaluate(el=>el===priorCell&&el.selectionStart===el.value.length),true);
  await check(body);
  await open('short',body);
  assert.deepEqual(await values(),[]);
});
async function viewMode(p,editing){
  await p.waitForFunction(editing=>!!document.querySelector('.mac-cell-sheet .mac-inline-tex')===editing,editing);
}
console.log('Mac cell layout uses neighboring TeX definitions and discards them on a file switch');
