import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCells} from './helpers/mac-cells.mjs';
import {startPreedit} from './helpers/preedit.mjs';

await test(async(p,k,f,q)=>{
  const {select,expect,open,menu}=await macCells(p,k,q);
  const hints=()=>q('.mac-cell-sheet .mac-style-hint').evaluateAll(list=>list.map(el=>el.dataset.marker));
  for(const mode of ['short','dense','fragment','paged']){
    const raw='晨光<BR />🌙\\|。',visible='晨光\n🌙|。',at=visible.length;
    const check=await open(mode,raw);
    for(const key of ['Escape','Tab','Backspace','Delete','Meta+b']){
      await k.press('Meta+b');await expect(visible,at);await check(raw);
      assert.deepEqual(await hints(),['**','**']);
      await k.press(key);await expect(visible,at);await check(raw);
      assert.deepEqual(await hints(),[]);
    }
    await k.press('Meta+b');await menu('underline');
    assert.deepEqual(await hints(),['<u>','</u>']);
    const ime=await startPreedit(p);
    await ime.compose('guan');await check(raw);
    assert.deepEqual(await hints(),[]);
    await ime.commit('观察');await expect(visible+'<u>观察</u>',at+5);await check(raw+'<u>观察</u>');
    await menu('undo');await expect(visible,at);await check(raw);
    await menu('redo');await expect(visible+'<u>观察</u>',at+5);await check(raw+'<u>观察</u>');
    await menu('undo');await k.press('Meta+i');await k.press('ArrowLeft');
    await k.insertText('月');await check(raw.slice(0,-1)+'月。');
    await menu('undo');await select(at);await menu('strike');await k.insertText('星|辰');
    await check(raw+'~~星\\|辰~~');
    await menu('undo');await check(raw);
  }
  const empty=await open('short','');
  await k.press('Meta+b');await expect('',0);
  assert.deepEqual(await hints(),['**','**']);
  await empty('');await k.type('Sun');
  await expect('**Sun**',5);await empty('**Sun**');
  await k.press('Meta+b');await expect('Sun',3);await empty('Sun');
  const check=await open('fragment','**Sky**.');
  await k.press('Meta+b');await k.press('Shift+Tab');await k.press('Shift+Tab');
  assert.deepEqual(await hints(),[]);await check('**Sky**.');
});
console.log('Mac cell format hints stay out of saved text and wrap only committed input');
