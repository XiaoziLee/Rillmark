import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCells} from './helpers/mac-cells.mjs';

await test(async(p,k,f,q)=>{
  const {open,select,expect,menu}=await macCells(p,k,q);
  const raw='月🌙\\|光<Br />',prefix='月🌙|光\n',at=prefix.length;
  const twice=async key=>{await k.press(key);await k.press(key)};
  for(const mode of ['short','dense','fragment','paged']){
    const check=await open(mode,raw+'aa\\|🌙bbcc');
    await select(at+5);
    await twice('Backspace');
    await expect(prefix+'aabbcc',at+2);await check(raw+'aabbcc');
    await twice('Delete');
    await expect(prefix+'aacc',at+2);await check(raw+'aacc');
    await menu('undo');await expect(prefix+'aabbcc',at+2);await check(raw+'aabbcc');
    await menu('undo');await expect(prefix+'aa|🌙bbcc',at+5);await check(raw+'aa\\|🌙bbcc');
    await menu('redo');await expect(prefix+'aabbcc',at+2);
    await menu('redo');await expect(prefix+'aacc',at+2);
    // A join deletes a visible LF but must restore the original <Br />.
    await twice('Backspace');await k.press('Backspace');
    await check('月🌙\\|光cc');
    await menu('undo');await expect(prefix+'cc',at);await check(raw+'cc');
    await menu('undo');await expect(prefix+'aacc',at+2);await check(raw+'aacc');
    await select(at+1,at+3,'backward');await k.press('Delete');await k.press('Delete');
    await check(raw+'a');
    await menu('undo');await expect(prefix+'ac',at+1);
    await menu('undo');await expect(prefix+'aacc',at+1,at+3,'backward');
  }
});
console.log('Mac repeated Delete and Backspace keep emoji, escaped pipes, opposite directions, line joins and selections separate');
