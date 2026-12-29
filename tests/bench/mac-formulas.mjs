import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {test} from '../browser.mjs';

const name='公式试写.md',source=readFileSync('docs/'+name,'utf8');
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.outbox=[];
    window.ipc={postMessage:raw=>outbox.push(JSON.parse(raw))};
  });
  await p.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,id)=>p.evaluate(({name,text,id})=>rillNative({type:'opened',name,text,documentId:id}),{name,text,id});
  await open(source,81);
  const check=async(text,modified=false)=>assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,modified]);
  const shot=async id=>{
    await p.evaluate(async()=>{await document.fonts.ready;await new Promise(requestAnimationFrame)});
    assert.ok(await p.evaluate(()=>paper.scrollWidth<=paper.clientWidth));
    await p.screenshot({path:'test-results/mac-formulas-'+id+'.png',animations:'disabled'});
  };
  assert.equal(await q('#paper math').count(),3);
  assert.equal(await q('#paper .rm-mixed-cases msqrt').count(),1);
  await shot('reader');
  await q('#paper p').first().click();await k.press('Meta+ArrowRight');await k.press('ArrowDown');
  assert.equal(await f.evaluate(el=>el.selectionStart),3);
  await k.press('Backspace');await check(source);
  await k.press('Meta+a');await k.insertText('x=\\frac{2}{8}');
  const edit=source.replace('x=\\frac{1}{4}','x=\\frac{2}{8}');
  await check(edit,true);
  assert.equal(await q('.equation-preview mfrac').count(),1);
  await p.evaluate(()=>rillNative({type:'menu',command:'save'}));
  const sent=await p.evaluate(()=>outbox.find(x=>x.op==='save')?.text);
  assert.equal(sent,edit);
  await k.press('Backspace');await p.evaluate(()=>rillNative({type:'saved',name:'公式试写.md'}));
  await check(edit.replace('{8}','{8'),true);
  await k.press('Meta+z');await check(edit);
  await k.press('Meta+Shift+z');await check(edit.replace('{8}','{8'),true);
  await k.press('Meta+z');await check(edit);
  await open(sent,82);await check(edit);
  await q('#paper msqrt').click();
  await q('#toast').waitFor({state:'hidden',timeout:6000});
  await shot('editing');
  assert.equal(await q('.equation-preview .rm-mixed-cases mtr').count(),3);
  await k.press('Meta+Enter');assert.equal(await f.inputValue(),'');
  await k.press('Meta+z');await k.press('ArrowDown');assert.match(await f.inputValue(),/^这块像素/);
  await check(edit);
}, {width:960,height:850});
console.log('Mac formula preview, delayed save acknowledgment, edit after save, undo, redo and reopen verified');
