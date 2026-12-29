import {test} from './browser.mjs';
import {pendingSelection} from './support/pending-input.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(10000);
  const select=pendingSelection(p,q);
  for(const raw of [false,true]){
    await select(raw);
    await k.insertText('已输入');await k.press('Control+s');
    const retained=async label=>{
      const result=await p.evaluate(()=>({pending:streamInput.pending,raw:state.raw,dirty,
        saves:downloads.length,focused:document.activeElement.id,alerts:document.querySelectorAll('dialog[open]').length}));
      assert.deepEqual(result,{pending:true,raw,dirty:false,saves:0,focused:'stream-selection',alerts:0},label);
    };
    await retained('before');
    for(const key of ['Control+/','ArrowLeft','ArrowDown','Control+f','Control+g']){
      await k.press(key);await retained(key);
    }
    for(const id of ['#source','#scan-file']){
      await q(id).click();
      await retained(id);
    }
    assert.equal(await q('#page-search').count(),0);
    await p.evaluate(()=>flow.jump({page:12,offset:0}));
    await retained('delayed jump');
    const area=await q('#scroll').boundingBox();
    await p.mouse.click(area.x+area.width/2,area.y+area.height/3);
    await retained('pointer');
    await k.insertText('还在🌿');
    await p.evaluate(()=>release());
    await p.waitForFunction(()=>!streamInput.pending&&downloads.length===1&&dirty);
    assert.ok(await p.evaluate(()=>exact('已输入还在🌿',downloads[0])));
    await k.press('Control+/');
    assert.equal(await p.evaluate(()=>state.raw),!raw);
    await k.press('Control+z');
    await p.waitForFunction(()=>!dirty&&streamSelection.current?.data);
    assert.ok(await p.evaluate(()=>exact(null)));
  }
});
console.log('Source, navigation, search and pointer input preserve the original pending range and save until ready');
