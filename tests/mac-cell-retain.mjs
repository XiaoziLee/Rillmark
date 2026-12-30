import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCells} from './helpers/mac-cells.mjs';

await test(async(p,k,f,q)=>{
  const {open,select,expect}=await macCells(p,k,q);
  const eq='\\frac{2x+1}{\\sin(2x+1)}',pair='![Bay](./bay.png) $'+eq+'$';
  await p.evaluate(()=>{
    state.inline=true;
    const canvas=document.createElement('canvas');
    canvas.width=24;canvas.height=16;
    window.raster=canvas.toDataURL();
  });
  const results=[];
  for(const mode of ['short','dense','fragment','paged']){
    const raw='🌙\\| **Wet** '+pair+' / '+pair,plain=raw.replace('\\|','|');
    const check=await open(mode,raw);
    const prefix='Weather map ';
    await select(0);
    await p.evaluate(async()=>{
      receiveImage('./bay.png',raster);
      const atoms=[...paper.querySelectorAll('.mac-cell-sheet :is(img,mfrac)')];
      await Promise.all(atoms.filter(a=>a.localName==='img').map(img=>img.decode()));
      let detach=0;
      const watcher=new MutationObserver(rows=>{
        for(const row of rows)for(const node of row.removedNodes)
          for(const atom of atoms)if(node.contains(atom))detach++;
      });
      watcher.observe(paper,{subtree:true,childList:true});
      window.stability=()=>{
        watcher.disconnect();
        const after=paper.querySelectorAll('.mac-cell-sheet :is(img,mfrac)');
        return {count:atoms.length,retained:atoms.every((a,i)=>a===after[i]),detach};
      };
    });
    await k.type(prefix);
    await expect(prefix+plain,prefix.length);
    await check(prefix+raw);
    results.push({mode,...await p.evaluate(()=>stability())});
    // Retained boxes must follow the new UTF-16 positions on both sides
    // of a subsequent change. Replace one expression, not its twin.
    const value=prefix+plain,at=value.indexOf(eq);
    const image=await q('.mac-cell-sheet img').last().boundingBox();
    await p.mouse.click(image.x+image.width/2,image.y+image.height/2);
    const label=value.lastIndexOf('Bay');
    await expect(value,label,label+3);
    await select(at,at+eq.length);
    await k.insertText('y^2');
    await check(prefix+raw.replace(eq,'y^2'));
    await select(0);
    await p.waitForFunction(()=>paper.querySelectorAll('.mac-cell-sheet math').length===2);
    const math=q('.mac-cell-sheet math');
    assert.equal(await math.nth(0).locator('msup').count(),1);
    assert.equal(await math.nth(1).locator('mfrac').count(),1);
  }
  console.log(JSON.stringify(results));
  for(const item of results){
    assert.equal(item.count,4,item.mode);
    assert.ok(item.retained,item.mode);
    assert.equal(item.detach,0,item.mode);
  }
});
console.log('Typing in a mixed Mac table cell keeps every unchanged picture and formula mounted');
