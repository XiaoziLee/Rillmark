import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {illustrations} from './helpers/mac-illustrations.mjs';

await test(async(p,k,f,q)=>{
  const {load,selected,expect,undo}=await illustrations(p,k,f,q);
  const md='![River](./water.png "Sky")',tag='<img src="./water.png" alt="Sun" width="90">';
  const source=q('.mac-picture-source'),image=q('.mac-picture-only img');
  for(const token of [md,'![](./water.png)',tag,'<img width="50%" src="./water.png">']){
    const text='# Morning\r\n\r\n'+token+'\r\n\r\nEvening\r\n';
    const html=token.startsWith('<'),start=html?0:2,label=html?token:token===md?'River':'';
    await load(text);
    const reader=q('#paper img'),before=await reader.boundingBox();
    await reader.click();
    await selected(start,label);
    assert.equal(await source.textContent(),token);
    await image.evaluate(async i=>{await i.decode();window.firstImage=i});
    const after=await image.boundingBox(),line=await source.boundingBox();
    assert.ok(after.y>=line.y+line.height-1&&Math.abs(line.y-before.y)<2,JSON.stringify({line,after,before}));
    for(const dim of ['x','width','height'])assert.ok(Math.abs(after[dim]-before[dim])<1.5,dim+JSON.stringify({after,before}));
    await expect(text);
    if(html){
      await k.press('Backspace');
      await expect(text.replace(token,''),true);
      await undo(text);
      await selected(start,label);
      await image.click();await selected(start,label);
    }else{
      await k.type('Water');
      await expect(text.replace(token,token.replace('['+label+']','[Water]')),true);
      assert.deepEqual(await image.evaluate(i=>[i===firstImage,i.alt,paths]),[true,'Water',['./water.png']]);
      await undo(text);await selected(start,label);
    }
    await k.press('Escape');await source.waitFor({state:'detached'});
    await reader.evaluate(i=>i.decode());
    const end=await reader.boundingBox();
    assert.ok(Math.abs(end.y-before.y)<1.5);
    await expect(text);
  }
  const external='![🌙](https://example.invalid/light.png)';
  await load(external);
  await q('.image-missing').click();
  await selected(2,'🌙');await expect(external);
  assert.deepEqual(await p.evaluate(()=>paths),[]);
  await load(md);
  await q('#paper img').click();
  await image.click({button:'right'});
  await q('#picture-menu').getByRole('button',{name:'图片尺寸与副本…'}).click();
  await q('#image-size[open]').waitFor();await k.press('Escape');
  await expect(md);
});
console.log('Mac pictures keep their size below the source. A click edits the label or selects a whole tag and undo restores it');
