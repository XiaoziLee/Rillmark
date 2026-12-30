import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  const network=[];
  await p.route(/^https?:/,r=>{network.push(r.request().url());return r.abort()});
  await p.addInitScript(()=>{
    window.__rillMac=true;
    window.sent=[];
    window.ipc={postMessage:s=>sent.push(JSON.parse(s))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const raw='![Sky](./sky.png "Night")',line='| 1 | 🌙\\| **North** '+raw+' $x^2$ |\r\n';
  const focus=q('#paper .grid-editor [data-col]:focus');
  for(const dense of [false,true]){
    const text='\ufeff'+(dense?'sky\n\n'.repeat(4100):'')+'| A | B |\r\n| --- | --- |\n'+line+'| 2 | ![Wait](./next.png) |\n';
    await p.evaluate(text=>{
      state.inline=true;sent.length=0;loadFile({name:'Sky.md',text});
      const c=document.createElement('canvas');c.width=76;c.height=42;
      window.png=c.toDataURL();
    },text);
    await k.press('Meta+End');await k.press('Escape');
    const first=q('tbody tr').first().locator('td').last();
    const img=first.locator('img');
    await img.waitFor({state:'attached'});
    await p.evaluate(()=>receiveImage('./sky.png',png));
    await img.evaluate(im=>im.decode());
    const before=await first.evaluate(td=>{window.seen=td.querySelector('img');return td.clientHeight});
    await img.click();await k.type('Sea');await k.press('Tab');
    assert.equal(await focus.inputValue(),'2');
    const face=first.locator('.mac-grid-face');
    assert.equal(await face.locator('img').count(),1);
    assert.deepEqual(await face.evaluate(el=>{
      const img=el.querySelector('img');
      return [el.parentNode.clientHeight,img===seen,img.alt,img.title,img.naturalHeight,
        el.querySelector('strong')?.textContent,!!el.querySelector('msup')];
    }),[before,true,'Sea','Night',42,'North',true]);
    const next=q('tbody tr').last().locator('.mac-grid-face').last();
    await p.evaluate(()=>receiveImage('./next.png',png));
    await next.locator('img').evaluate(el=>el.decode());
    // Re-enter an inactive cell through its transparent native field.
    const rect=await face.locator('img').boundingBox();
    await p.mouse.click(rect.x+rect.width/2,rect.y+rect.height/2);
    assert.equal(await focus.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'Sea');
    assert.equal(await p.evaluate(()=>serialized()),text.replace('![Sky]','![Sea]'));
    await focus.evaluate(el=>{
      const a=el.value.indexOf('./sky.png');
      el.setSelectionRange(a,a+9);
    });
    await k.insertText('https://example.invalid/sea.png');
    await k.press('Tab');
    await face.locator('.image-missing').waitFor();
    assert.ok((await face.textContent()).includes('Sea'));
    assert.ok(await p.evaluate(()=>sent.filter(m=>m.op==='image').every(m=>['./sky.png','./next.png'].includes(m.path))));
    await k.press('Meta+z');
    assert.equal(await p.evaluate(()=>serialized()),text.replace('![Sky]','![Sea]'));
    await k.press('Meta+z');
    assert.equal(await p.evaluate(()=>serialized()),text);
  }
  assert.deepEqual(network,[]);
});
console.log('Tab preserves the loaded picture and row height while updating captions, pending images and unavailable paths');
