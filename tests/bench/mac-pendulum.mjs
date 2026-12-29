import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {test} from '../browser.mjs';

const name='秋千的节拍.md',text=readFileSync('docs/'+name,'utf8');
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(({name,text})=>rillNative({type:'opened',name,text,documentId:33}),{name,text});
  const check=async()=>assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  const frame=async file=>{
    await p.evaluate(async()=>{
      await document.fonts.ready;
      for(let i=0;i<4;i++)await new Promise(requestAnimationFrame);
    });
    await p.screenshot({path:'test-results/'+file+'.png',animations:'disabled'});
  };
  assert.equal(await q('#paper p math').count(),2);
  assert.equal(await q('#paper math[display=block] msqrt mfrac').count(),1);
  assert.equal(await q('#paper table tbody tr').count(),2);
  assert.equal(await q('#paper input[type=checkbox]').count(),3);
  await frame('pendulum');
  await q('#paper p').filter({hasText:'绳长变为'}).click();
  await k.press('Meta+ArrowLeft');
  for(let i=0;i<3;i++)await k.press('ArrowRight');
  await k.press('ArrowUp');
  assert.equal(await f.evaluate(el=>el.selectionStart), (await f.inputValue()).indexOf('\n$$'));
  await frame('pendulum-source');
  await k.press('ArrowDown');await k.insertText('新');
  assert.equal(await p.evaluate(()=>serialized()),text.replace('绳长变为','绳长变新为'));
  await k.press('Meta+z');await check();await k.press('Escape');
  await q('#paper p math').first().click();
  assert.equal(await q('.inline-preview mi').textContent(),'L');
  await k.press('ArrowUp');
  assert.ok((await f.inputValue()).startsWith('> 选定'));
  await check();
  console.log('Pendulum manuscript passed inline and display entry, quote, remembered caret, edit and exact undo');
},{width:890,height:960});
