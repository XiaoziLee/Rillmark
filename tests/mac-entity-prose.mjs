import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:s=>sent.push(JSON.parse(s))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,at)=>p.evaluate(({text,at})=>{
    syntaxFeatures.highlight=true;
    sent.length=0;loadFile({name:'Tides.md',text});if(at!=null)draw(at);
  },{text,at});
  const line=':smile: \\*浪\\* ==A &amp; B &lt; C== 🌊 &#x1F30A; 终点 **暮** [A &amp; B](a.md) $\\frac{3}{4}$';
  const doc='\ufeff'+line+'\r\n\r\nSecond.';
  await open(doc);
  // The glyph is a surrogate pair. Both sides must map to the original
  // entity boundaries, without landing inside the preceding emoji.
  const point=await q('#paper strong').evaluate(el=>{
    const node=el.previousSibling,b=blocks.find(b=>b.node.contains(el));
    const i=node.data.indexOf('终'),r=new Range();
    r.setStart(node,i);r.setEnd(node,i+1);const rect=r.getBoundingClientRect();
    const j=node.data.lastIndexOf('🌊');
    return [[rect.left+rect.width*.1,rect.top+rect.height/2],
      [j,j+1,j+2].map(k=>sourceOffset(b,node,k)-b.start)];
  });
  const start=line.indexOf('&#x');
  assert.deepEqual(point[1],[start,start,start+9]);
  await p.mouse.click(...point[0]);
  assert.equal(await f.evaluate(el=>el.selectionStart),line.indexOf('终'));
  const sheet=q('.inline-sheet'),mark=sheet.locator('mark');
  assert.equal(await mark.textContent(),'A & B < C');
  assert.equal(await sheet.locator('a').textContent(),'A & B');
  assert.equal(await sheet.locator('mfrac').count(),1);
  await mark.locator('.inline-punctuation').first().click();
  assert.equal(await f.evaluate(e=>e.selectionStart),line.indexOf('&amp;')+4);
  assert.ok((await mark.textContent()).includes('&amp;'));
  await f.evaluate(el=>{const i=el.value.indexOf('amp');el.setSelectionRange(i,i+3,'backward')});
  await k.insertText('gt');
  const edit=doc.replace('&amp;','&gt;');
  assert.equal(await p.evaluate(()=>serialized()),edit);
  await k.press('Meta+z');assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[doc,false]);
  await k.press('Meta+Shift+z');assert.equal(await p.evaluate(()=>serialized()),edit);
  await k.press('Meta+s');
  assert.equal(await p.evaluate(()=>sent.filter(m=>m.op==='save').at(-1).text),edit);
  await k.press('Escape');
  assert.equal(await q('#paper mark').textContent(),'A > B < C');

  const text='&lt;img src=x&gt; &amp;lt; &NotEqualTilde; &bogus; \x60&amp;\x60 &#42;字&#42; 后';
  await open(text,text.length);
  assert.equal(await sheet.textContent(),'<img src=x> &lt; ≂\u0338 &bogus; &amp; *字* 后');
  assert.equal(await sheet.locator('img,em').count(),0);
  assert.equal(await sheet.locator('code').textContent(),'&amp;');
  await open('A &copy; B',10);
  assert.equal(await sheet.textContent(),'A © B');
  await k.insertText('!');
  assert.equal(await p.evaluate(()=>serialized()),'A &copy; B!');
});
console.log('Mac entity clicks preserve source spelling through highlight, links, code, math, selection, undo and save');
