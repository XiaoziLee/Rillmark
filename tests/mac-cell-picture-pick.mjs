import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCells} from './helpers/mac-cells.mjs';

await test(async(p,k,f,q)=>{
  const {open,select,expect,menu}=await macCells(p,k,q);
  await p.evaluate(()=>{
    state.inline=true;
    const post=ipc.postMessage;
    const c=document.createElement('canvas');c.width=44;c.height=24;
    const png=c.toDataURL();
    ipc.postMessage=raw=>{
      const {op,path}=JSON.parse(raw);
      if(op==='image')queueMicrotask(()=>receiveImage(path,path==='./sky.png'?png:null));
      else post(raw);
    };
  });
  const reader=q('#paper tbody tr').last().locator('td').last(),view=q('.mac-cell-sheet');
  const img='![Sky](./sky.png)',expr='\\frac{x}{y}';
  const raw='🌙\\| '+img+' $'+expr+'$<BR />'+img+' **Sky** $'+expr+'$';
  const plain=raw.replace('\\|','|').replace('<BR />','\n');
  const second=plain.indexOf('![Sky]',plain.indexOf('![Sky]')+1)+2;
  const tex=plain.lastIndexOf(expr);
  for(const mode of ['short','dense','fragment','paged']){
    const check=await open(mode,raw);
    await k.press('Escape');
    await reader.locator('img').last().evaluate(img=>img.decode());
    await reader.locator('img').last().click();
    await expect(plain,second,second+3);await check(raw);
    await k.type('Bay');await check(raw.replace('<BR />![Sky]','<BR />![Bay]'));
    await menu('undo');await expect(plain,second,second+3);
    await k.press('Escape');
    await reader.locator('mfrac').last().locator('mi').last().click();
    await expect(plain,tex,tex+expr.length);await check(raw);
    await q('.inline-preview mfrac').waitFor();
    assert.equal(await view.locator('img').count(),2);
    // Click the same image after entering the cell. Its right-hand
    // neighbour repeats the alt text and must remain independent.
    await select(plain.length);await view.locator('img').last().evaluate(img=>img.decode());
    const rect=await view.locator('img').last().boundingBox();
    await p.mouse.click(rect.x+rect.width*.7,rect.y+rect.height/2);
    await expect(plain,second,second+3);await check(raw);
    await k.press('Escape');
    await reader.locator('strong').click();
    const word=plain.lastIndexOf('Sky');
    const at=await p.evaluate(()=>document.activeElement.selectionStart);
    assert.ok(at>=word&&at<=word+3,mode+' expected '+word+' but got '+at);
    await check(raw);
  }
  const missing=await open('short','![](./missing.png) **After**');
  await k.press('Escape');
  await reader.locator('.image-missing').click();
  await expect('![](./missing.png) **After**',2);
  await k.type('Sky');await missing('![Sky](./missing.png) **After**');
  await menu('undo');await expect('![](./missing.png) **After**',2);
});
console.log('Mac picture clicks select the exact label before and during cell editing without capturing nearby text or math');
