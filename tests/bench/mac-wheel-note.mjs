import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from '../browser.mjs';
import {writeSample} from '../helpers/sample-png.mjs';

const text=await readFile('docs/mac-0.33.23/Wheel.md','utf8');
await test(async(p,k,f,q)=>{
  await p.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:raw=>sent.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,documentId)=>p.evaluate(({text,documentId})=>
    rillNative({type:'opened',text,documentId,name:'Wheel.md'}),{text,documentId});
  const table=text.slice(text.indexOf('| Time'),text.indexOf('\n\n###'));
  const cell=q('.grid-editor input:focus');
  await open(table,101);await k.press('Meta+Home');await k.press('ArrowUp');
  await k.type('### ');await q('.mac-heading-draft').waitFor();await k.type('Angles');
  await k.press('Meta+End');assert.equal(await cell.inputValue(),'2π rad/s');
  await k.press('ArrowUp');assert.equal(await cell.inputValue(),'π rad/s');
  await k.press('ArrowDown');assert.equal(await cell.evaluate(el=>el.selectionStart),0);
  await k.press('ArrowDown');await k.type('> ');await q('.mac-structured blockquote').waitFor();
  await k.type('One turn.');await k.press('Escape');
  assert.equal(await p.evaluate(()=>serialized()),'### Angles\n\n'+table+'\n\n> One turn.');
  await open(text,102);
  assert.equal(await q('#paper table tbody tr').count(),3);
  assert.equal(await q('#paper .rm-frac-product').count(),4);
  assert.equal(await q('#paper .math-error').count(),0);
  const bottom=await p.evaluate(async()=>{
    await document.fonts.ready;
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    return Math.ceil(paper.lastElementChild.getBoundingClientRect().bottom);
  });
  assert.ok(bottom>500&&bottom<950,String(bottom));
  await writeSample('wheel.png',await p.screenshot({animations:'disabled',clip:{x:40,y:32,width:880,height:bottom-6}}));
  await q('#paper p math').filter({has:q('.rm-frac-variable')}).locator('mfrac').click();
  const old='\\omega=\\frac{d\\theta}{dt}';
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),old);
  const next='\\omega=\\frac{\\mathrm{d}\\theta}{\\mathrm{d}t}';
  await k.insertText(next);
  assert.equal(await p.evaluate(()=>serialized()),text.replace(old,next));
  await k.press('Meta+z');
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  await k.press('Meta+Shift+z');await k.press('Escape');await k.press('Meta+s');
  assert.equal(await p.evaluate(()=>sent.filter(m=>m.op==='save').at(-1).text),text.replace(old,next));
},{width:960,height:1000});
console.log('Typed a heading and quote around the wheel table and edited an angular rate through undo, redo and save');
