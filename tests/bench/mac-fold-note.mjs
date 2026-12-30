import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from '../browser.mjs';
import {writeSample} from '../helpers/sample-png.mjs';

const text=await readFile('docs/mac-0.33.24/Folds.md','utf8');
await test(async(p,k,f,q)=>{
  await p.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:raw=>sent.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,documentId)=>p.evaluate(({text,documentId})=>
    rillNative({type:'opened',text,name:'Folds.md',documentId}),{text,documentId});
  await open(text,111);
  const fractions=q('#paper tbody mfrac');
  assert.equal(await fractions.count(),6);
  assert.equal(await q('#paper .math-error').count(),0);
  const bottom=await p.evaluate(async()=>{
    await document.fonts.ready;
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    return Math.ceil(paper.lastElementChild.getBoundingClientRect().bottom);
  });
  assert.ok(bottom>400&&bottom<960,String(bottom));
  await writeSample('folds.png',await p.screenshot({animations:'disabled',clip:{x:40,y:32,width:880,height:bottom-6}}));
  const cell=q('.grid-editor input:focus');
  const expect=async(value,pos)=>assert.deepEqual(await cell.evaluate(el=>
    [el.value,el.selectionStart,el.selectionEnd]),[value,pos,pos]);
  const half='\\frac{3^2}{2}',line='Left $'+half+'$ and right $'+half+'$';
  const more='=4.5',next=text.replace('right $'+half+'$',()=>'right $'+half+more+'$');
  await fractions.nth(3).click();await expect(line,line.length-1);
  await k.insertText(more);
  await k.press('ArrowRight');await k.press('ArrowRight');await expect('9 cm²',0);
  for(let i=0;i<'9 cm²'.length+1;i++)await k.press('ArrowRight');
  await expect('4 cm',0);
  await k.press('ArrowLeft');await expect('9 cm²',5);
  assert.equal(await p.evaluate(()=>serialized()),next);
  await k.press('Meta+z');await expect(line,line.length-1);
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  await k.press('Meta+Shift+z');await k.press('Escape');await k.press('Meta+s');
  const saved=await p.evaluate(()=>sent.filter(m=>m.op==='save').at(-1).text);
  assert.equal(saved,next);
  await open(saved,112);
  const both=q('#paper tbody tr').nth(1).locator('math');
  assert.equal(await both.count(),2);
  assert.ok(!(await both.first().textContent()).includes('4.5'));
  assert.ok((await both.last().textContent()).includes('4.5'));
},{width:960,height:1000});
console.log('Edited only the right fraction and crossed a row before undo, redo, save and reopening the saved Markdown');
