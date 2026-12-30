import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:raw=>sent.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const load=async text=>p.evaluate(text=>{
    sent.length=0;state.inline=true;
    rillNative({type:'opened',documentId:32,name:'Rivers.md',text});
  },text);
  const offset=()=>f.evaluate(e=>[e.selectionStart,e.selectionEnd]);
  const check=async(text,dirty=false)=>assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,dirty]);
  const left='\ufeffRiver[^bend] and Moon[^bend].\r\n\r\n',right='\r\n\r\nEnd.\n';
  const tex='\\frac{(2x)^2}{x^2}';
  const row='[^bend]: Morning 🌛 *Sky* $'+tex+'$ **bend**.';
  const text=left+row+right;
  const def=q('#paper .mac-definition'),head=def.locator('.mac-note-key');
  const target=async(el,n)=>{
    const xy=await el.evaluate((e,n)=>{
      const range=new Range();
      range.setStart(e.firstChild,n);range.collapse(true);
      const box=range.getBoundingClientRect();
      return [box.x,box.y+box.height/2];
    },n);
    await p.mouse.click(...xy);
  };
  await load(text);
  const back=def.locator('.footnote-back');
  assert.equal(await back.count(),2);
  assert.ok(await back.first().evaluate(e=>!!(e.previousElementSibling?.matches('p'))));
  const bounds=await head.boundingBox();
  await target(def.locator('p'),3);
  const at=row.indexOf('Morning')+3;
  assert.deepEqual(await offset(),[at,at]);
  assert.equal(await head.textContent(),'bend');
  const live=await head.boundingBox();
  assert.ok(Math.abs(live.x-bounds.x)<1&&Math.abs(live.y-bounds.y)<1);
  assert.equal(await def.locator('em').textContent(),'Sky');
  assert.equal(await def.locator('mfrac').count(),1);
  await k.insertText('潮');
  await check(text.replace('Morning','Mor潮ning'),true);
  assert.deepEqual(await back.allTextContents(),['↩1','↩2']);
  await back.last().click();
  assert.ok(await q('span.footnote-ref').last().evaluate(e=>e===document.activeElement));
  assert.equal(await p.evaluate(()=>state.caret),'River[^bend] and Moon'.length);
  await check(text.replace('Morning','Mor潮ning'),true);
  await k.press('Meta+z');await check(text);
  await k.press('Escape');await target(head,2);
  assert.deepEqual(await offset(),[4,4]);
  await k.press('Backspace');
  await check(text.replace('[^bend]:','[^bnd]:'),true);
  assert.equal(await head.textContent(),'bnd');
  assert.equal(await back.count(),0);
  await k.press('Meta+z');await check(text);
  await k.press('Escape');
  await def.locator('mfrac').click();
  const body=row.indexOf(tex);
  assert.deepEqual(await offset(),[body,body+tex.length]);
  await k.type('4');await check(text.replace(tex,'4'),true);
  await k.press('Meta+z');await check(text);
  await k.press('Escape');
  await target(def.locator('strong'),1);
  assert.deepEqual(await offset(),[row.lastIndexOf('bend')+1,row.lastIndexOf('bend')+1]);

  const extra='\r\n\r\n    第二段 **晚霞**。';
  await load(left+row+extra+right);
  await target(def.locator('p').last().locator('strong'),1);
  const second=row.length+2+4+'第二段 **晚'.length;
  assert.deepEqual(await offset(),[second,second]);
  assert.equal(await def.locator('mfrac').count(),1);
  await k.insertText('🌙');
  const saved=(left+row+extra+right).replace('晚霞','晚🌙霞');
  await check(saved,true);
  await k.press('Meta+s');
  assert.equal(await p.evaluate(()=>sent.find(m=>m.op==='save')?.text),saved);
  // Before the reply arrives the live definition still owns its source.
  // A formula in the first paragraph can follow an edit in the second.
  await q('.inline-sheet mfrac').click();
  assert.deepEqual(await f.evaluate(el=>[el===document.activeElement,el.selectionStart,el.selectionEnd]),
    [true,body,body+tex.length]);
  await k.insertText('4');await check(saved.replace(tex,'4'),true);
  await k.press('Meta+z');await check(saved,true);
  await load(saved);
  assert.equal(await def.locator('p').count(),2);
  assert.equal(await def.locator('strong').last().textContent(),'晚🌙霞');
  await check(saved);

  await load('');await f.focus();
  await k.type('[^bend]: *Sky*');
  assert.equal(await head.textContent(),'bend');
  assert.equal(await def.locator('em').textContent(),'Sky');
  await k.press('Meta+/');
  assert.equal(await f.inputValue(),'[^bend]: *Sky*');
  assert.equal(await def.count(),0);

  await load('River[^bend] Morning[^sky]\n\n[^bend]: first\n\n[^bend]: second');
  await def.last().locator('p').click();
  assert.equal(await def.last().locator('.footnote-back').count(),0);
  await f.fill('[^sky]: second');
  await def.last().locator('.footnote-back').click();
  assert.ok(await q('span.footnote-ref').last().evaluate(e=>e===document.activeElement));
  await check('River[^bend] Morning[^sky]\n\n[^bend]: first\n\n[^sky]: second',true);
});
console.log('Mac note definitions keep label, styled body, TeX, Unicode and subsequent paragraphs editable at the clicked source offsets');
