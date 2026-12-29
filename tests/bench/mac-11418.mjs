// Exercise Mac writing shortcuts in a single draft and compare the saved Markdown.
import {test} from '../browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:s=>sent.push(JSON.parse(s))};
  });
  await p.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=text=>p.evaluate(text=>rillNative({type:'opened',name:'河边的日出.md',text,documentId:135}),text);
  const shot=async(name,count=14)=>{
    await p.waitForFunction(count=>document.querySelector('#count').textContent===count+' 字',count);
    await p.evaluate(async()=>{await document.fonts.ready;await new Promise(requestAnimationFrame)});
    await p.screenshot({path:'test-results/typing-'+name+'.png',animations:'disabled'});
  };
  const check=async text=>assert.equal(await p.evaluate(()=>serialized()),text);
  const title='### 河边的日出',quote=title+'\n\n> 窗边\n\n';
  await open('');await f.focus();
  for(let i=0;i<3;i++)await k.press('Shift+Digit3');
  await k.press('Space');await k.insertText('河边的日出');await check(title);
  assert.equal(await q('.mac-structured h3').textContent(),title);
  await shot('draft',5);await k.press('Enter');
  assert.equal(await q('h3').textContent(),'河边的日出');
  await k.press('Shift+Period');await k.press('Space');await k.insertText('窗边');
  await k.press('Enter');await k.press('Enter');await check(quote);
  await k.insertText('观察 sunrise 之后');
  for(let i=0;i<6;i++)await k.press('ArrowLeft');
  await k.press('Meta+b');const bold=quote+'观察 **sunrise** 之后';
  await check(bold);assert.equal(await f.evaluate(t=>t.selectionStart),9);
  await shot('bold',12);
  await k.press('Meta+ArrowRight');await k.insertText('。');
  await k.press('Meta+k');await k.insertText('图片');
  await k.press('ArrowRight');await k.press('ArrowRight');await k.insertText('./湖.jpg');
  const text=bold+'。[图片](./湖.jpg)';
  await check(text);await shot('link');
  await k.press('Meta+z');await check(bold+'。[图片]()');
  await k.press('Meta+Shift+z');await check(text);
  await k.press('Meta+s');
  const saved=await p.evaluate(()=>sent.filter(m=>m.op==='save').at(-1)?.text);
  assert.equal(saved,text);await open(saved);await check(text);
  assert.equal(await q('h3').textContent(),'河边的日出');
  assert.equal(await q('blockquote').innerText(),'窗边');
  assert.equal(await q('#paper strong').innerText(),'sunrise');
  assert.equal(await q('#paper a').innerText(),'图片');
  await shot('saved');
  console.log('Typing, caret, undo/redo, save request and reopen passed\n'+text);
},{width:820,height:390});
