import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from '../browser.mjs';
import {writeSample} from '../helpers/sample-png.mjs';

const text=await readFile('docs/mac-0.33.25/Wheel.md','utf8');
await test(async(p,k,f,q)=>{
  await p.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:raw=>sent.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,documentId)=>p.evaluate(({text,documentId})=>
    rillNative({type:'opened',text,name:'Wheel.md',documentId}),{text,documentId});
  await open(text,211);
  assert.equal(await q('#paper tbody br').count(),2);
  assert.equal(await q('#paper mfrac .rm-frac-product').count(),1);
  assert.equal(await q('#paper .math-error').count(),0);
  const bottom=await p.evaluate(async()=>{
    await document.fonts.ready;
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    return Math.ceil(paper.lastElementChild.getBoundingClientRect().bottom);
  });
  assert.ok(bottom>400&&bottom<960,String(bottom));
  await writeSample('wheel.png',await p.screenshot({animations:'disabled',clip:{x:40,y:32,width:880,height:bottom-6}}));
  const cell=q('#paper .grid-editor [data-col]:focus');
  const expect=async(value,a,b=a)=>assert.deepEqual(await cell.evaluate(el=>
    [el.value,el.selectionStart,el.selectionEnd]),[value,a,b]);
  await q('#paper tbody td').first().click();
  await k.press('Enter');
  const original='Outer dot\n6 cm from the center';
  await expect(original,0,original.length);
  await cell.evaluate(el=>el.setSelectionRange(10,10));
  await k.insertText('Blue');
  await k.press('Shift+Enter');await expect('Outer dot\nBlue\n6 cm from the center',15);
  await k.press('Meta+z');await expect('Outer dot\nBlue6 cm from the center',14);
  await k.press('Meta+Shift+z');await expect('Outer dot\nBlue\n6 cm from the center',15);
  await k.press('Tab');await expect('$12\\pi$ cm',0,10);
  const next=text.replace('Outer dot<br />','Outer dot<br />Blue<br />');
  await k.press('Escape');await k.press('Meta+s');
  const saved=await p.evaluate(()=>sent.filter(m=>m.op==='save').at(-1).text);
  assert.equal(saved,next);await open(saved,212);
  assert.equal(await q('#paper tbody br').count(),3);
  assert.equal(await q('#paper tbody tr').count(),2);
  assert.equal(await q('#paper mfrac .rm-frac-product').count(),1);
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[next,false]);
},{width:960,height:1000});
console.log('The wheel note keeps two physical table rows after Return, Shift-Return, undo, redo, Tab, save and reopen');
