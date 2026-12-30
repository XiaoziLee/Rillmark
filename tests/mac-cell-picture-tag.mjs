import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCells} from './helpers/mac-cells.mjs';

await test(async(p,k,f,q)=>{
  const {open,expect,select,menu}=await macCells(p,k,q);
  await p.evaluate(()=>{
    const post=ipc.postMessage;
    const c=document.createElement('canvas');c.width=76;c.height=62;
    const data=c.toDataURL();
    ipc.postMessage=s=>{
      const m=JSON.parse(s);
      if(m.op==='image')queueMicrotask(()=>receiveImage(m.path,data));
      else post(s);
    };
  });
  const path='./stream-light.png',tag='<img src="'+path+'" width="72" alt="Sun">';
  const reader=q('tbody tr').last().locator('td').last();
  const bar=q('.mac-cell-picture'),source=q('.mac-picture-source');
  for(const mode of ['short','dense','fragment','paged']){
    const check=await open(mode,tag);
    await k.press('Escape');
    await reader.locator('img').click();
    await expect(tag,0,tag.length);
    assert.equal(await source.textContent(),tag);
    assert.equal(await bar.locator('img').evaluate(async img=>{await img.decode();return img.width}),72);
    await check(tag);
    await bar.locator('.mac-picture-address').click();
    await expect(tag,tag.indexOf(path),tag.indexOf(path)+path.length);
    await bar.locator('.mac-picture-caption').click();
    await expect(tag,tag.indexOf('Sun'),tag.indexOf('Sun')+3);
    await k.type('Sea');await check(tag.replace('Sun','Sea'));
    await menu('undo');await check(tag);
    await expect(tag,tag.indexOf('Sun'),tag.indexOf('Sun')+3);
    // Clicking in a mixed cell must select just the one tag, even with
    // two identical images and a different physical line break spelling.
    const raw='🌄 '+tag+'<Br /> '+tag+' **Sun**',plain=raw.replace('<Br />','\n');
    const same=await open(mode,raw),at=plain.lastIndexOf(tag);
    await select(plain.length);
    const img=q('.mac-cell-sheet img').last();
    await img.evaluate(el=>el.decode());
    const box=await img.boundingBox();
    await p.mouse.click(box.x+box.width/2,box.y+box.height/2);
    await expect(plain,at,at+tag.length);
    assert.equal(await source.textContent(),tag);
    await k.press('Backspace');
    await same(raw.replace(' '+tag+' **','  **'));
    await menu('undo');await same(raw);
    await expect(plain,at,at+tag.length);
  }
},{width:900,height:720});
console.log('A click selects an HTML image tag, its preview edits just the path or label, and undo restores the exact tag');
