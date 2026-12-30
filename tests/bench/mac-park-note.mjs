// One continuous Mac note. Exercise the real Markdown keystrokes, TeX
// picker, preview, undo history and native save payload in the same editor.
import {test} from '../browser.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  await p.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:s=>sent.push(JSON.parse(s))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const title='A walk through the park';
  const quote='Walk 500 m, then cross a square park diagonally. Each side is 1 km long.';
  const line='The route is $d=\\frac{1}{2}$ km long.';
  const original='### '+title+'\n\n> '+quote+'\n\n'+line;
  const final=original.replace('}$ km',()=>'}+\\sqrt{2}$ km');
  assert.equal(readFileSync('docs/mac-0.33.15/Park.md','utf8'),final+'\n');
  const raw=()=>p.evaluate(()=>serialized());
  const capture=async label=>{
    await p.evaluate(async()=>{
      await document.fonts.ready;
      for(let i=0;i<3;i++)await new Promise(r=>requestAnimationFrame(r));
    });
    await p.screenshot({path:'test-results/park-'+label+'.png',animations:'disabled',
      clip:{x:0,y:36,width:800,height:({typing:275,preview:225,reading:176})[label]}});
  };
  await p.evaluate(()=>rillNative({type:'opened',name:'Park.md',text:'',documentId:276}));
  await f.focus();await k.type('### ');
  assert.ok(await q('.mac-structured h3').isVisible());
  await k.insertText(title);await k.press('Enter');await k.type('> ');
  assert.ok(await q('.mac-structured blockquote').isVisible());
  await k.insertText(quote);await k.press('Enter');await k.press('Enter');
  await k.insertText(line);await k.press('Escape');
  assert.equal(await raw(),original);
  await q('#paper mfrac').click();
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'d=\\frac{1}{2}');
  await k.press('ArrowRight');await k.type('+\\sq');
  await q('.mac-tex-docked .mac-tex-unknown').waitFor();
  await q('.math-option[aria-selected=true] msqrt').waitFor();
  await capture('typing');
  const partial=original.replace('}$ km',()=>'}+\\sq$ km');
  assert.equal(await raw(),partial);
  await k.press('Tab');
  assert.equal(await f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)),'x');
  await k.type('2');await k.press('Tab');
  await q('.inline-preview msqrt').waitFor();
  assert.equal(await raw(),final);
  await capture('preview');
  await k.press('Meta+z');assert.notEqual(await raw(),final);
  await k.press('Meta+Shift+z');assert.equal(await raw(),final);
  await k.press('Escape');
  await q('#paper msqrt').waitFor();
  assert.equal(await q('.inline-math-tools').count(),0);
  assert.equal(await q('#paper h3').textContent(),title);
  assert.equal(await q('#paper blockquote').textContent().then(s=>s.trim()),quote);
  await capture('reading');
  await k.press('Meta+/');assert.equal(await f.inputValue(),final);
  await k.press('Meta+/');await k.press('Meta+s');
  assert.equal(await p.evaluate(()=>sent.filter(m=>m.op==='save').at(-1)?.text),final);
  console.log('Park note retained the exact source through typing, preview, undo, redo and save');
},{width:800,height:500});
