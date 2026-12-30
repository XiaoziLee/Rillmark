import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCells} from './helpers/mac-cells.mjs';

await test(async(p,k,f,q)=>{
  const {open,select,expect,menu,cell}=await macCells(p,k,q);
  const network=[];
  await p.route(/^https?:/,r=>{network.push(r.request().url());return r.abort()});
  await p.evaluate(()=>{
    const post=ipc.postMessage;
    const c=document.createElement('canvas');c.width=71;c.height=46;
    window.raster=c.toDataURL();
    window.reads=[];
    ipc.postMessage=raw=>{
      const {op,path}=JSON.parse(raw);
      if(op==='image'){
        reads.push(path);
        if(path==='./湖 🌙.png')queueMicrotask(()=>receiveImage(path,null,'找不到'));
      }else post(raw);
    };
  });
  const bar=q('.mac-cell-picture'),address=bar.locator('.mac-picture-address'),caption=bar.locator('.mac-picture-caption');
  const part='![湖](<./湖 🌙.png> "湖")',raw='🌊\\| '+part+'<Br/>'+part+' **End**';
  const plain=raw.replace('\\|','|').replace('<Br/>','\n');
  const at=plain.lastIndexOf('![湖]')+2,pos=plain.lastIndexOf('./湖');
  const path='./湖 🌙.png',end=pos+path.length;
  const patched=s=>s.slice(0,s.lastIndexOf(path))+'./sea.png'+s.slice(s.lastIndexOf(path)+path.length);
  const bounds=()=>cell.evaluate(input=>{const r=input.closest('tr').getBoundingClientRect();return [r.top,r.height]});
  for(const mode of ['short','dense','fragment','paged']){
    await p.evaluate(()=>reads.length=0);
    const check=await open(mode,raw),before=await bounds();
    await select(at,at+1);
    await bar.locator('.image-missing').waitFor();
    assert.equal(await address.textContent(),path);
    assert.equal(await caption.textContent(),'湖');
    const rect=await bar.boundingBox();
    assert.ok(rect.x>=0&&rect.x+rect.width<=460&&rect.y>=0&&rect.y+rect.height<=620,JSON.stringify(rect));
    await address.click();await expect(plain,pos,end);await check(raw);
    await caption.click();await expect(plain,at,at+1);await check(raw);
    await address.click();await k.type('./sea.png');
    await expect(patched(plain),pos+9);await check(patched(raw));
    await p.waitForFunction(()=>reads.includes('./sea.png'));
    assert.deepEqual(await p.evaluate(()=>[...new Set(reads)]),[path,'./sea.png']);
    await p.evaluate(()=>receiveImage('./sea.png',raster));
    assert.equal(await bar.locator('img').evaluate(async img=>{await img.decode();return img.naturalWidth}),71);
    assert.deepEqual(await bounds(),before);
    await menu('undo');await expect(plain,pos,end);await check(raw);
    await menu('redo');await expect(patched(plain),pos+9);await check(patched(raw));
    const stale=await caption.elementHandle();
    await select(0);await bar.waitFor({state:'detached'});
    await stale.evaluate(el=>el.click());
    await stale.dispose();
    await expect(patched(plain),0);
    await check(patched(raw));
  }
  // Select a quoted HTML src, retaining the surrounding tag and width.
  const html='<img title="🌙" src="x&amp;y.png" alt="Bay" width="32">';
  const saved=await open('short',html);
  const bay=html.indexOf('Bay'),x=html.indexOf('x&amp;');
  await select(bay,bay+3);await address.click();await expect(html,x,x+11);
  await k.insertText('bay.png');await saved(html.replace('x&amp;y.png','bay.png'));
  await menu('undo');await expect(html,x,x+11);await saved(html);
  // Visiting an external destination must not fetch it.
  const remote='![Web](https://example.invalid/example.png)';
  const same=await open('short',remote);
  await select(2,5);await bar.locator('.image-missing').waitFor();
  await address.click();await expect(remote,7,remote.length-1);
  await k.press('Escape');await bar.waitFor({state:'detached'});await same(remote);
  assert.deepEqual(network,[]);
  const shared='| A | B |\n| --- | --- |\n| 1 | ![Sky][photo] |\n| 2 | ![Hill][photo] |\n\n[photo]: ./shared.png "Day"';
  await p.evaluate(text=>{
    loadFile({name:'Lake.md',text});
    receiveImage('./shared.png',raster);
  },shared);
  await q('tbody img').last().click();
  await expect('![Hill][photo]',2,6);
  await bar.waitFor();
  assert.equal(await address.textContent(),'./shared.png');
  assert.ok(await address.isDisabled());
  await k.type('Sea');
  assert.equal(await p.evaluate(()=>serialized()),shared.replace('Hill','Sea'));
  await menu('undo');
  assert.equal(await p.evaluate(()=>serialized()),shared);
},{width:460,height:620});
console.log('Missing pictures can be repaired in the floating Mac preview without losing labels, quotes, entities or undo ranges');
