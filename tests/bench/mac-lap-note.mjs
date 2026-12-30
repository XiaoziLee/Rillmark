// Rehearse a short keyboard entry, then revise the printed example.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from '../browser.mjs';
import {writeSample} from '../helpers/sample-png.mjs';

const text=await readFile('docs/mac-0.33.21/Laps.md','utf8');
await test(async(p,k,f,q)=>{
  await p.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:raw=>sent.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,id)=>p.evaluate(({text,documentId})=>rillNative({type:'opened',text,documentId,name:'Laps.md'}),{text,documentId:id});
  await open('',81);await f.focus();
  await k.type('### ');await q('.mac-structured h3').waitFor();
  await k.insertText('Speed and time');await k.press('Enter');
  await k.type('> ');await q('.mac-structured blockquote').waitFor();
  await k.insertText('The time fell from $t_\\alpha$ to $t_\\beta$.');
  assert.equal(await q('.inline-sheet .rm-flat-index').count(),2);
  assert.equal(await p.evaluate(()=>serialized()),'### Speed and time\n\n> The time fell from $t_\\alpha$ to $t_\\beta$.');

  await open(text,82);
  const links=q('#paper a[data-heading="Log"]');
  assert.deepEqual(await links.allTextContents(),['first lap','second lap']);
  assert.equal(await q('#paper .rm-frac-index').count(),2);
  assert.equal(await q('#paper table tbody tr').count(),2);
  await p.evaluate(async()=>{
    await document.fonts.ready;
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
  });
  await writeSample('lake.png',await p.screenshot({animations:'disabled',
    clip:{x:40,y:32,width:880,height:737}}));
  await q('#paper blockquote').click();
  await f.evaluate(el=>{
    const i=el.value.indexOf('fell');
    el.setSelectionRange(i,i+4,'backward');
  });
  await q('.inline-sheet .mac-text-selection').waitFor();
  await p.evaluate(()=>{window.kept=[...paper.querySelectorAll('.inline-sheet msub')]});
  await k.insertText('dropped');
  assert.ok(await p.evaluate(()=>kept.length===2&&kept.every(node=>node.isConnected)));
  const edited=text.replace('fell','dropped');
  assert.equal(await p.evaluate(()=>serialized()),edited);
  await k.press('Meta+z');assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  await k.press('Meta+Shift+z');await k.press('Escape');await k.press('Meta+s');
  assert.equal(await p.evaluate(()=>sent.filter(m=>m.op==='save').at(-1).text),edited);
  await links.last().click({modifiers:['Meta']});
  assert.equal(await p.evaluate(()=>state.caret),edited.indexOf('### Log'));
},{width:960,height:820});
console.log('Typed heading and quote markers, revised the lap times, preserved both Greek indices and followed the shared log link');
