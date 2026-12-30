import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from '../browser.mjs';
import {writeSample} from '../helpers/sample-png.mjs';

const text=await readFile('docs/mac-0.33.22/Turn.md','utf8');
await test(async(p,k,f,q)=>{
  await p.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:raw=>sent.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,documentId)=>p.evaluate(({text,documentId})=>
    rillNative({type:'opened',text,documentId,name:'Turn.md'}),{text,documentId});
  await open('',101);await f.focus();
  await k.type('### ');await q('.mac-heading-draft').waitFor();
  await k.type('Watch the sign');await k.press('Enter');
  await k.type('> ');await q('.mac-structured blockquote').waitFor();
  await k.type('Velocity ');await k.insertText("$s'(t)$");await k.type(' turns negative.');
  assert.equal(await q('.inline-sheet .rm-prime').count(),1);
  await k.press('Enter');await k.press('Enter');await k.type(':stopwatch: ');
  assert.equal(await q('.inline-sheet .inline-alias').textContent(),'⏱');
  assert.equal(await p.evaluate(()=>serialized()),"### Watch the sign\n\n> Velocity $s'(t)$ turns negative.\n\n:stopwatch: ");

  await open(text,102);
  assert.equal(await q('#paper table tbody tr').count(),3);
  assert.equal(await q('#paper mfrac').count(),1);
  assert.equal(await q('#paper h3').textContent(),'Watch the sign');
  await p.evaluate(async()=>{
    await document.fonts.ready;
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
  });
  await writeSample('cart.png',await p.screenshot({animations:'disabled',clip:{x:40,y:32,width:880,height:750}}));
  const prime=q('#paper p .rm-prime').first();
  await prime.click();
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),"s'(t)");
  const revised=text.replace("velocity $s'(t)$","velocity $v(t)$");
  await k.insertText('v(t)');
  assert.equal(await p.evaluate(()=>serialized()),revised);
  await k.press('Meta+z');
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  await k.press('Meta+Shift+z');await k.press('Escape');await k.press('Meta+s');
  assert.equal(await p.evaluate(()=>sent.filter(m=>m.op==='save').at(-1).text),revised);
},{width:960,height:840});
console.log('Typed a heading, quote, derivative and alias, edited one prime, then checked undo, redo and save');
