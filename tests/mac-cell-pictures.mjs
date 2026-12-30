import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCells} from './helpers/mac-cells.mjs';

await test(async(p,k,f,q)=>{
  const {open,select,expect,menu,cell}=await macCells(p,k,q);
  await p.evaluate(()=>{
    state.inline=true;
    const send=ipc.postMessage;
    window.requests=[];
    ipc.postMessage=raw=>{
      const msg=JSON.parse(raw);
      if(msg.op==='image')requests.push(msg.path);
      else send(raw);
    };
    const c=document.createElement('canvas');c.width=48;c.height=33;
    window.png=c.toDataURL();
  });
  const view=q('.mac-cell-sheet');
  for(const mode of ['short','dense','fragment','paged']){
    const raw='🌙\\| **Bay** ![月](./moon.png "Moon")<Br />![光](./moon.png "Light") $x^2$ tail';
    const value=raw.replace('\\|','|').replace('<Br />','\n');
    await p.evaluate(()=>requests.length=0);
    const check=await open(mode,raw);
    assert.equal(await view.locator('img').count(),2,mode+' should retain both images while typing');
    assert.equal(await view.locator('strong').textContent(),'Bay');
    assert.equal(await view.locator('msup mi').textContent(),'x');
    await p.evaluate(()=>window.original=[...paper.querySelectorAll('.mac-cell-sheet img')]);
    await k.type('abc');
    await check(raw+'abc');await expect(value+'abc',value.length+3);
    // The host reply arrives after three repaints and belongs to both slots.
    const info=await p.evaluate(async()=>{
      receiveImage('./moon.png',png);
      const live=[...paper.querySelectorAll('.mac-cell-sheet img')];
      await Promise.all(live.map(img=>img.decode()));
      return [requests,live.map((img,i)=>[img===original[i],img.naturalHeight,img.alt,img.title])];
    });
    assert.deepEqual(info,[['./moon.png'],[[true,33,'月','Moon'],[true,33,'光','Light']]]);
    await menu('undo');await check(raw);await expect(value,value.length);
    await menu('redo');await check(raw+'abc');
    const x=value.indexOf('x^2');
    await select(x,x+3);
    await q('.inline-preview msup').waitFor();
    assert.equal(await view.locator('img').count(),2);
    await k.type('z');await check(raw.replace('x^2','z')+'abc');
    await menu('undo');await expect(value+'abc',x,x+3);
    assert.equal(await view.locator('img').count(),2);
    const at=value.indexOf('光');
    await select(at,at+1);
    await view.locator('.mac-link-address').waitFor();
    assert.equal(await view.locator('img').count(),1);
    assert.equal(await view.locator('img').getAttribute('alt'),'月');
    assert.equal(await view.locator('.mac-text-selection').textContent(),'光');
    assert.equal(await view.locator('math').count(),1);
    await k.insertText('风');await check(raw.replace('光','风')+'abc');
    await menu('undo');await expect(value+'abc',at,at+1);
    assert.ok(await cell.evaluate(el=>el===document.activeElement));
  }
});
console.log('Mac cell pictures, TeX and adjacent styles survive typing, delayed decoding, undo and redo');
