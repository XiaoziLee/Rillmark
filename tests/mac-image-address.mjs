import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {illustrations} from './helpers/mac-illustrations.mjs';

await test(async(p,k,f,q)=>{
  const {load,selected,expect,undo}=await illustrations(p,k,f,q);
  const address=q('.mac-picture-source .mac-link-address');
  const original='./water.png';
  for(const token of ['![./water.png](<./water.png> "Sky")','<img alt="./water.png" src="./water.png" width="64">',
    '<img src="./water.png" alt="🌙" width="78">']){
    const text=token+'\r\n\r\nEvening';
    const path=token.lastIndexOf(original);
    await load(text);
    await q('#paper img').click();
    await address.click();await selected(path,original);
    await expect(text);await k.press('Shift+Tab');await selected(0,'');
    await q('.inline-sheet img').click();
    await address.click();await selected(path,original);
    const replacement='./tide.png';
    await k.insertText(replacement);
    const updated=text.slice(0,path)+replacement+text.slice(path+original.length);
    await expect(updated,true);
    await p.waitForFunction(()=>paths.includes('./tide.png'));
    await p.evaluate(()=>receiveImage('./tide.png',river));
    await q('.inline-sheet img').evaluate(i=>i.decode());
    await k.press('Tab');
    await selected(token.length+replacement.length-original.length,'');
    await expect(updated,true);
    await undo(text);await selected(path,original);
  }
  const md='![River](./water.png "Sky")';
  await load(md);await q('#paper img').click();
  await address.click();await k.type('morning.png');
  await p.waitForFunction(()=>paths.includes('morning.png'));
  assert.deepEqual(await p.evaluate(()=>paths),[original,'morning.png']);
  const after=md.replace(original,'morning.png');
  await expect(after,true);
  await address.click();await selected(md.indexOf(original),'morning.png');
  await k.type('evening.png');
  await p.waitForFunction(()=>paths.includes('evening.png'));
  await p.evaluate(()=>{
    receiveImage('evening.png',river);
    receiveImage('morning.png',null,'old');
  });
  assert.equal(await q('.inline-sheet img').getAttribute('data-path'),'evening.png');
  await k.press('Meta+z');await expect(after,true);
  await undo(md);
  await load(md);
  await q('#paper img').click();await address.click();await k.type('skip.png');
  await load('Next');await p.waitForTimeout(280);
  assert.deepEqual(await p.evaluate(()=>paths),[]);
  await expect('Next');
  const reference='![Lake][river]\n\n[river]: ./water.png';
  await load(reference);await q('#paper img').click();
  await selected(2,'Lake');assert.equal(await address.count(),0);await expect(reference);
});
console.log('Source address clicks exclude quotes, captions and shared references. Smart Tab exits, and late or abandoned local reads stay isolated');
