import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCells} from './helpers/mac-cells.mjs';

await test(async(p,k,f,q)=>{
  const {open,select,expect,menu,cell}=await macCells(p,k,q);
  await p.evaluate(()=>{
    const post=ipc.postMessage;
    window.seen=[];
    const c=document.createElement('canvas');
    c.width=168;c.height=102;
    window.png=c.toDataURL();
    ipc.postMessage=s=>{
      const m=JSON.parse(s);
      if(m.op==='image'){
        seen.push(m.path);
        if(m.path==='./walk.png')queueMicrotask(()=>receiveImage(m.path,png));
      }else post(s);
    };
  });
  const original='![River](./walk.png "Sky")',alt='River',name='./walk.png';
  const source=q('.mac-picture-source');
  const bar=q('.mac-cell-picture'),image=bar.locator('img');
  const verify=async()=>{
    await image.evaluate(el=>el.decode());
    const rects=await cell.evaluate(el=>{
      const td=el.closest('td');
      const rect=e=>{const {left,top,width,height,right,bottom}=e.getBoundingClientRect();return {left,top,width,height,right,bottom}};
      return [rect(td),rect(td.querySelector('.mac-picture-source')),rect(paper.querySelector('.mac-cell-picture img'))];
    });
    const [td,src,img]=rects;
    assert.ok(img.top>=src.bottom&&img.left>=td.left&&img.right<=td.right&&img.bottom<=td.bottom,JSON.stringify(rects));
    assert.equal(img.width,168,'Use the rendered size below the source');
    assert.equal(img.height,102);
    return td;
  };
  for(const mode of ['short','dense','fragment','paged']){
    const check=await open(mode,original);
    await k.press('Escape');
    const row=q('tbody tr').last();
    const before=await row.boundingBox();
    await row.locator('img').click();
    await expect(original,2,2+alt.length);
    assert.equal(await source.textContent(),original);
    const first=await verify();
    assert.ok(Math.abs(first.top-before.y)<1.5,JSON.stringify({mode,before,first}));
    await image.evaluate(el=>window.loadedImage=el);
    await k.type('Water');
    const renamed=original.replace('River','Water');
    await check(renamed);
    assert.equal(await image.evaluate(el=>el===loadedImage),true);
    assert.deepEqual(await verify(),first);
    await bar.locator('.mac-picture-address').click();
    const at=renamed.indexOf(name);
    await expect(renamed,at,at+name.length);
    await image.click();
    await expect(renamed,2,7);
    await bar.locator('.mac-picture-address').click();
    await bar.locator('.mac-picture-caption').click();
    await expect(renamed,2,7);
    await menu('undo');await expect(original,2,7);await check(original);
    await verify();
    await k.press('Escape');await bar.waitFor({state:'detached'});
    assert.equal((await row.boundingBox()).height,before.height);
    await check(original);
  }
  const html='<img src="./walk.png" width="72" alt="Sun">';
  const check=await open('short',html);
  await select(html.indexOf('Sun'),html.indexOf('Sun')+3);
  assert.equal(await image.evaluate(async img=>{await img.decode();return img.width}),72);
  await bar.locator('.mac-picture-address').click();await k.type('./new.png');
  await p.waitForFunction(()=>seen.includes('./new.png'));
  assert.deepEqual(await p.evaluate(()=>[...new Set(seen)]),['./walk.png','./new.png']);
  await p.evaluate(()=>receiveImage('./new.png',png));
  await image.evaluate(img=>img.decode());
  assert.equal(await image.getAttribute('data-path'),'./new.png');
  await check(html.replace(name,'./new.png'));
  await menu('undo');await check(html);
  await expect(html,html.indexOf(name),html.indexOf(name)+name.length);
},{width:860,height:790});
console.log('Single table pictures stay under their source and keep their rendered dimensions during caption edits');
