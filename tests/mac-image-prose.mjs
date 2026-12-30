import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {illustrations} from './helpers/mac-illustrations.mjs';

await test(async(p,k,f,q)=>{
  const {load,selected,expect,undo}=await illustrations(p,k,f,q);
  const image='![River🌳](./water.png "Sky")',ref='![River🌳][lake]';
  const html='<img src="./water.png" alt="River🌳" width="60">';
  const lead='🌙 '+String.fromCharCode(96)+image+String.fromCharCode(96)+' '+image+' $x^2$ ';
  const body=lead+image+' 与 '+html+' '+ref+'。';
  const text=body+'\r\n\r\n[lake]: ./water.png "Sky"\r\n';
  for(const picked of [1,2,3]){
    await load(text);
    await q('#paper img').nth(picked).click();
    const token=[null,image,html,ref][picked],offset=body.lastIndexOf(token);
    await selected(offset+(picked===2?0:2),picked===2?html:'River🌳');
    assert.equal(await q('.mac-picture-source').textContent(),token);
    assert.equal(await q('.inline-sheet img').count(),4);
    assert.equal(await q('.inline-sheet msup').count(),1);
    const src=await q('.mac-picture-source').boundingBox();
    const img=await q('.inline-sheet img').nth(picked).boundingBox();
    assert.ok(img.y>src.y,JSON.stringify({src,img}));
    if(picked===2){
      await q('.mac-picture-label').click();
      await selected(body.indexOf('River🌳',offset),'River🌳');
    }
    await p.evaluate(()=>window.boxes=[...paper.querySelectorAll('.inline-sheet img,.inline-sheet msup')]);
    await k.insertText('海🌊');
    const updated=body.slice(0,offset)+token.replace('River🌳','海🌊')+text.slice(offset+token.length);
    await expect(updated,true);
    assert.ok(await p.evaluate(()=>boxes.every(b=>b.isConnected)));
    await undo(text);
    await selected(body.indexOf('River🌳',offset),'River🌳');
  }
  for(const prefix of ['### ','> ','- [x] ','- 早晨\n- ']){
    const line=prefix+image+' **天空**';
    await load(line);
    await q('#paper img').click();
    await selected(prefix.length+2,'River🌳');
    await k.insertText('水');
    assert.equal(await q('.inline-sheet strong').textContent(),'天空');
    await expect(line.replace('River🌳','水'),true);
    await undo(line);
  }
  await load(text);
  await p.evaluate(()=>paper.querySelector('img').alt='stale');
  await q('#paper img').nth(1).click();
  assert.equal(await q('.mac-picture-source').count(),0);
  await expect(text);
});
console.log('Reading clicks verify every picture in order. Repeated labels, code, equations and references keep independent positions');
