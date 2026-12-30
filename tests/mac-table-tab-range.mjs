import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {setup,source} from './helpers/long-rows.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const focused=q('.grid-editor input:focus');
  const expect=async(value,col)=>{
    await p.waitForFunction(()=>!flow.reading&&!pageBusy&&document.activeElement.matches('.grid-editor input'));
    assert.deepEqual(await focused.evaluate(el=>[el.value,+el.dataset.col,el.selectionStart,el.selectionEnd]),
      [value,col,0,value.length]);
  };
  const exact=async text=>assert.ok(await p.evaluate(async text=>{
    const all=state.large?new TextDecoder('utf-8',{ignoreBOM:true}).decode(
      await patchedWebDocument(browserFile,sortedPatches()).arrayBuffer()):serialized();
    return all===text;
  },text));
  for(const prefix of ['','雨。\n\n'.repeat(4500)]){
    const text='\ufeff'+prefix+'| 日期 | 气温 |\r\n| --- | ---: |\n| 一 | 月🌙\\|光 |\r\n| 乙 | **暖** |\r\n';
    await p.evaluate(s=>loadFile({name:'Samples.md',text:s}),text);
    await k.press('Meta+End');
    await k.press('Shift+Tab');await expect('乙',0);
    await k.press('Shift+Tab');await expect('月🌙|光',1);
    await k.press('Tab');await expect('乙',0);
    await k.press('Tab');await expect('**暖**',1);
    await k.press('Shift+Tab');await k.press('Shift+Tab');
    await k.insertText('晴|好');await exact(text.replace('月🌙\\|光','晴\\|好'));
    await k.press('Meta+z');await expect('月🌙|光',1);await exact(text);
    await k.press('ArrowLeft');
    assert.deepEqual(await focused.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd]),['月🌙|光',0,0]);
    await k.press('ArrowLeft');
    assert.deepEqual(await focused.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd]),['一',1,1]);
    assert.equal(await p.evaluate(()=>dirty),false);
  }
  for(const large of [false,true]){
    const text='\ufeff'+(large?source:source.slice(0,320000).trimEnd());
    await setup(p,text);await p.evaluate(()=>atData(1));
    const last=await focused.evaluate(el=>{
      const tr=el.closest('table').rows[el.closest('table').rows.length-1];
      const n=Number(tr.cells[0].textContent.slice(1));
      streamTable.open(active.block,tr.cells[2]);
      return n;
    });
    assert.ok(last>1);
    await k.press('Tab');await expect('r'+(last+1),0);
    assert.ok(await p.evaluate(()=>active.block.gridPart.repeated));
    await k.press('Shift+Tab');await expect('t'+last,2);
    await k.press('Tab');await expect('r'+(last+1),0);
    await k.insertText('北|南');await exact(text.replace('| r'+(last+1)+' |','| 北\\|南 |'));
    await k.press('Meta+z');await expect('r'+(last+1),0);await exact(text);
    assert.equal(await p.evaluate(()=>dirty),false);
  }
},{width:790,height:565});
console.log('Mac Tab and Shift-Tab select a complete decoded cell, including across repeated headers and byte-exact undo');
