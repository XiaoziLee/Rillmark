import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCells} from './helpers/mac-cells.mjs';

await test(async(p,k,f,q)=>{
  const {cell,select,expect,open,menu}=await macCells(p,k,q);
  await p.evaluate(()=>{state.inline=true});
  for(const mode of ['short','dense','fragment','paged']){
    const initial='🌙\\|前<Br />早晨ABC123 结束',check=await open(mode,initial);
    const plain='🌙|前\n早晨ABC123 结束';
    await select(7);await k.press('Meta+b');
    await expect(plain.replace('ABC123','**ABC123**'),9);
    await check(initial.replace('ABC123','**ABC123**'));
    await k.insertText('New');await check(initial.replace('ABC123','**NewABC123**'));
    await menu('bold');await check(initial.replace('ABC','NewABC'));await expect(plain.replace('ABC','NewABC'),10);
    await k.press('Meta+z');await expect(plain.replace('ABC123','**NewABC123**'),12);
    await k.press('Meta+z');await expect(plain.replace('ABC123','**ABC123**'),9);
    await k.press('Meta+z');await expect(plain,7);await check(initial);
    await select(6);await menu('underline');await check(initial.replace('早晨','<u>早晨</u>'));
    await expect(plain.replace('早晨','<u>早晨</u>'),9);
    await menu('underline');await expect(plain,6);await check(initial);
    await select(5);await k.press('Meta+i');await check(initial.replace('早晨','*早晨*'));
    await k.press('Meta+i');await check(initial);
    const code=await open(mode,'## 朝霞 之后');
    await select(4);await menu('code');await code('## \x60朝霞\x60 之后');
    await k.press('Meta+b');await code('## \x60朝霞\x60 之后');
    await menu('code');await code('## 朝霞 之后');
  }
  const first=await open('short','sunrise light');
  await select(0);await k.press('Meta+b');await expect('**sunrise** light',2,9);
  await k.insertText('甲');await first('**甲** light');
  const rich='前 **日<BR />出** [地点](./sunrise.md) $x^2$ \\(y^2\\)';
  const visible=rich.replace('<BR />','\n'),guard=await open('short',rich);
  for(const part of ['sunrise','x^','y^']){
    await select(visible.indexOf(part)+1);await k.press('Meta+i');await guard(rich);
  }
  await select(visible.indexOf('出'));await k.press('Meta+b');
  await guard(rich.replaceAll('**',''));await expect(visible.replaceAll('**',''),4);
  await k.press('Meta+z');await guard(rich);
  await select(visible.indexOf('地点')+1);await menu('strike');await guard(rich.replace('地点','~~地点~~'));
  assert.equal(await cell.evaluate(el=>el.value.slice(el.selectionStart-1,el.selectionStart+1)),'地点');
});
console.log('Mac cell shortcuts follow the writing run at the caret and preserve existing code, TeX, links and hard breaks');
