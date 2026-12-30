import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCells} from './helpers/mac-cells.mjs';

await test(async(p,k,f,q)=>{
  const {cell,select,expect,open,menu}=await macCells(p,k,q);
  for(const mode of ['short','dense','fragment','paged']){
    const base='晨光<BR/>🌙\\|观察 sunrise 🌅',visible='晨光\n🌙|观察 sunrise 🌅';
    const check=await open(mode,base),at=visible.indexOf('rise');
    await select(at);await k.press('Meta+k');
    await expect(visible.replace('sunrise','[sunrise]()'),at+1);
    await check(base.replace('sunrise','[sunrise]()'));
    await k.insertText('X');await check(base.replace('sunrise','[sunXrise]()'));
    await menu('link');await expect(visible.replace('sunrise','sunXrise'),at+1);
    await menu('undo');await expect(visible.replace('sunrise','[sunXrise]()'),at+2);
    await menu('undo');await expect(visible.replace('sunrise','[sunrise]()'),at+1);
    await menu('undo');await expect(visible,at);await check(base);
    await select(3,8);await menu('link');
    await expect('晨光\n[🌙|观察]() sunrise 🌅',4,9,'backward');
    await k.press('ArrowRight');await k.press('ArrowRight');await k.press('ArrowRight');
    await k.insertText('./sky.md');
    const linked='晨光<BR/>[🌙\\|观察](./sky.md) sunrise 🌅';
    await check(linked);
    await k.press('Shift+Tab');
    const link=q('#paper tbody tr').last().locator('a');
    assert.equal(await link.textContent(),'🌙|观察');
    await k.press('Tab');await select(11,15);await menu('link');await check(linked);
    await select(7);await k.press('Meta+k');await check(base);
    await k.press('Meta+z');await check(linked);
    assert.equal(await cell.evaluate(el=>el.selectionStart),7);
  }
  const source='这里。',check=await open('short',source);
  await k.press('Meta+k');await expect('这里。[]()',4);
  await k.insertText('地址');await check('这里。[地址]()');
  const raw='前 \x60sun\x60 $x^2$ ![image](./file.jpg)',keep=await open('short',raw);
  await p.evaluate(()=>{state.inline=true});
  for(const s of ['sun','x^','image']){
    await select(raw.indexOf(s)+1);await k.press('Meta+k');await keep(raw);
  }
});
console.log('Mac cell links preserve editable labels, paths, Markdown escapes and the original selection');
