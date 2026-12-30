import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:s=>sent.push(JSON.parse(s))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const tex='\\frac{a}{b}',img='![月](./moon.png)';
  const run=img+' （$'+tex+'$）。';
  const line='早晨 '+run+' **夜晚** '+run+' 结束';
  async function load(text){
    await p.evaluate(async text=>{
      sent.length=0;loadFile({name:'Tides.md',text});
      const c=document.createElement('canvas');c.width=64;c.height=32;
      for(const m of sent)if(m.op==='image')receiveImage(m.path,c.toDataURL());
      draw(0);
      const sheet=paper.querySelector('.inline-sheet');
      window.boxes=[...sheet.querySelectorAll('img,mfrac')];
      await Promise.all(boxes.filter(b=>b.localName==='img').map(b=>b.decode()));
      window.detached=false;
      window.watcher?.disconnect();
      window.watcher=new MutationObserver(rows=>{
        if(rows.some(row=>[...row.removedNodes].some(node=>boxes.some(el=>node.contains(el)))))
          window.detached=true;
      });
      watcher.observe(paper,{subtree:true,childList:true});
    },text);
  }
  const stable=()=>p.evaluate(()=>!detached&&boxes.every(el=>el.isConnected));
  const selection=()=>f.evaluate(el=>[el.selectionStart,el.value.slice(el.selectionStart,el.selectionEnd)]);
  await load(line);
  assert.equal(await p.evaluate(()=>boxes.length),4);
  await k.insertText('海🌙');await k.type('Sea ');
  const edited='海🌙Sea '+line;
  assert.ok(await stable());
  await q('.inline-sheet img').nth(1).click();
  assert.deepEqual(await selection(),[edited.lastIndexOf(img)+2,'月']);
  await k.insertText('星');
  assert.equal(await p.evaluate(()=>serialized()),edited.replace('夜晚** ![月]','夜晚** ![星]'));
  await k.press('Meta+z');assert.equal(await p.evaluate(()=>serialized()),edited);

  await load(line);
  await k.insertText('海🌙');
  assert.ok(await stable());
  await q('.inline-sheet mfrac').nth(1).locator('mi').last().click();
  assert.deepEqual(await selection(),[('海🌙'+line).lastIndexOf(tex),tex]);
  await k.insertText('z^2');
  assert.equal(await q('.inline-sheet img').count(),2);
  assert.equal(await q('.inline-sheet mfrac').count(),1);
  await k.press('Meta+z');assert.equal(await p.evaluate(()=>serialized()),'海🌙'+line);

  const html='前 <img src="./moon.png" alt="月" width="63"> 后';
  await load(html);
  await k.insertText('🌙');
  assert.ok(await stable());
  const changed=html.replace('63','39').replace('月','星');
  await f.fill(changed);
  assert.deepEqual(await q('.inline-sheet img').evaluate(i=>[i.alt,i.getAttribute('width')]),['星','39']);
  assert.equal(await p.evaluate(()=>serialized()),changed);
});
console.log('Typing does not detach adjacent equations or pictures. Later clicks and resized images use current source positions');
