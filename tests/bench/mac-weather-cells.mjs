import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from '../browser.mjs';
import {writeSample} from '../helpers/sample-png.mjs';

const text=await readFile('docs/mac-0.33.26/Weather.md','utf8');
await test(async(p,k,f,q)=>{
  await p.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await p.addInitScript(()=>{
    window.__rillMac=true;
    window.sent=[];
    window.ipc={postMessage:raw=>sent.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,documentId)=>p.evaluate(({text,documentId})=>{
    state.inline=true;
    rillNative({type:'opened',text,name:'Weather.md',documentId});
  },{text,documentId});
  await open(text,236);
  const row=q('#paper tbody tr').nth(1);
  assert.equal(await q('#paper tbody math').count(),6);
  await row.locator('strong').click();
  const cell=q('#paper .grid-editor [data-col]:focus');
  const word='ridge';
  await cell.evaluate((el,word)=>{
    const at=el.value.indexOf(word);
    el.setSelectionRange(at,at+word.length,'backward');
  },word);
  await k.press('Meta+i');
  assert.equal(await q('.mac-cell-sheet .mac-text-selection').textContent(),word);
  assert.equal(await q('.mac-cell-sheet strong').textContent(),'Second flash');
  assert.equal(await q('.mac-cell-sheet math').count(),1);
  await p.mouse.move(3,3);
  const bottom=await p.evaluate(async()=>{
    await document.fonts.ready;
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    return Math.ceil(paper.lastElementChild.getBoundingClientRect().bottom);
  });
  assert.ok(bottom>400&&bottom<950,String(bottom));
  await writeSample('weather.png',await p.screenshot({animations:'disabled',clip:{x:40,y:32,width:880,height:bottom-6}}));
  await k.insertText('summit');
  const next=text.replace('near the ridge','near the *summit*');
  await k.press('Meta+z');await k.press('Meta+z');
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  await k.press('Meta+Shift+z');await k.press('Meta+Shift+z');
  assert.equal(await p.evaluate(()=>serialized()),next);
  await k.press('Meta+s');
  const saved=await p.evaluate(()=>sent.filter(m=>m.op==='save').at(-1).text);
  assert.equal(saved,next);await open(saved,237);
  assert.equal(await row.locator('em').textContent(),'summit');
  assert.equal(await q('#paper tbody math').count(),6);
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[next,false]);
},{width:960,height:1000});
console.log('The storm note preserves all six equations after selection, formatting, replacement, undo, redo, save and reopen');
