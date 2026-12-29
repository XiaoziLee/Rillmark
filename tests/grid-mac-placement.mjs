import {smartTab} from './helpers/smart-tab.mjs';
import {test} from './browser.mjs';
import assert from 'node:assert/strict';

for(const width of [520,1040])await test(async(p,k,f,q)=>{
  await p.addInitScript(smartTab);
  await p.addInitScript(()=>{window.ipc={postMessage(){}};window.__rillMac=true});
  await p.reload();await q('body[data-ready]').waitFor();
  const grid='| 原始 | 结果 |\n| --- | ---: |\n| 128 | 255 |\n| **亮度对比度调整** | $x^2$ |';
  const open=async text=>p.evaluate(text=>{
    state.inline=true;rillNative({type:'opened',text,name:'灰度.md',documentId:3});
  },text);
  const cells=()=>q('th,td').evaluateAll(nodes=>nodes.map(el=>{
    const {left,top,width,height}=el.getBoundingClientRect();
    return [left,top,width,height];
  }));
  const same=async expected=>{
    const actual=await cells();
    assert.equal(actual.length,expected.length);
    for(let i=0;i<expected.length;i++)for(let j=0;j<4;j++){
      assert.ok(Math.abs(expected[i][j]-actual[i][j])<1,JSON.stringify({i,j,expected,actual}));
    }
  };
  for(const text of [grid+'\n\n下文','上文\n\n'+grid+'\n\n下文']){
    await open(text);
    const expected=await cells();
    const tail=await q('p').last().boundingBox();
    const header=()=>q('th').first().evaluate(el=>getComputedStyle(el).backgroundColor);
    const tint=await header();
    assert.notEqual(tint,await q('body').evaluate(el=>getComputedStyle(el).backgroundColor));
    await q('td').first().click();
    await same(expected);
    assert.equal(await header(),tint);
    assert.ok(await q('td strong').isVisible());
    assert.ok(await q('td msup').isVisible());
    const bar=await q('.grid-bar').boundingBox();
    assert.ok(bar.y>=0&&bar.y+bar.height<=expected[0][1],JSON.stringify({bar,expected}));
    assert.deepEqual(await q('p').last().boundingBox(),tail);
    await k.press('Tab');await same(expected);
    assert.equal(await q('input:focus').inputValue(),'255');
    await k.press('Shift+Tab');await same(expected);
    await q('p').last().click();
    await same(expected);
    assert.equal(await q('.grid-bar').count(),0);
    assert.equal(await p.evaluate(()=>serialized()),text);
  }
  await open(grid);
  await q('td msup').click();await k.press('Tab');
  assert.equal(await q('tbody tr').count(),2);
  assert.equal(await q('.mac-grid input:focus').evaluate(el=>el.selectionStart),5);
  await k.press('Tab');
  assert.equal(await q('tbody tr').count(),3);
  assert.deepEqual(await q('.mac-grid input:focus').evaluate(el=>[el.dataset.row,el.dataset.col]),['3','0']);
  assert.ok((await q('.mac-grid input:focus').boundingBox()).height>=34);
  await k.insertText('后续');
  await k.press('Tab');
  assert.equal(await q('tr').last().locator('.mac-grid-face').first().textContent(),'后续');
  await k.press('Escape');
  assert.equal(await q('tr').last().locator('td').first().textContent(),'后续');
},{width,height:625});
console.log('Mac table toolbar stays in the preceding gap, preserving reading layout, neighboring formatting and next-row entry');
