import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:s=>sent.push(JSON.parse(s))};
    localStorage.setItem('rillmark.tab.formats','1');
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const img=q('.inline-sheet img');
  const before='🫧 **岸边** ',alt='月🌕 &amp; 海';
  for(const attrs of ['width="50%"','width="93" height="44"','style="zoom:75%;"']){
    const text=before+'<img src="./岸.png" alt="'+alt+'" '+attrs+' /> $a$ 后文';
    const reader=await p.evaluate(async text=>{
      sent.length=0;loadFile({name:'Shore.md',text});
      const c=document.createElement('canvas');c.width=96;c.height=24;
      for(const m of sent)if(m.op==='image')receiveImage(m.path,c.toDataURL());
      const img=paper.querySelector('img');
      await img.decode();
      const {width,height}=img.getBoundingClientRect();
      draw(blocks[0].end);
      return {width,height};
    },text);
    const editor=await img.evaluate(async el=>{
      await el.decode();
      const {width,height}=el.getBoundingClientRect();
      return {width,height,alt:el.alt};
    });
    assert.equal(editor.alt,'月🌕 & 海');
    for(const k of ['width','height'])assert.ok(Math.abs(reader[k]-editor[k])<1,JSON.stringify({attrs,reader,editor}));
    await k.insertText('字');
    assert.equal(await img.count(),1);
    await img.click();
    assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),text.slice(before.length,text.indexOf(' />')+3));
    await q('.mac-picture-label').click();
    assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),alt);
    assert.equal(await q('.inline-sheet strong').textContent(),'岸边');
    assert.equal(await q('.inline-sheet math').count(),1);
    await k.insertText('夜色');
    await k.press('Tab');
    assert.equal(await img.getAttribute('alt'),'夜色');
    assert.equal(await p.evaluate(()=>serialized()),text.replace(alt,'夜色')+'字');
    await k.press('Meta+z');
    assert.equal(await p.evaluate(()=>serialized()),text+'字');
    await k.press('Meta+z');
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  }
});
console.log('In place Mac typing preserves percentage widths, pixel heights, zoom, entity ranges and neighboring math');
