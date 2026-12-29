// Run from the repository with RILLMARK_ENGINE=webkit and the Mac editor page.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {test} from '../browser.mjs';

const name='日出观察.md',source=readFileSync('docs/'+name,'utf8');
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:raw=>sent.push(JSON.parse(raw))};
  });
  await p.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=text=>p.evaluate(({text,name})=>rillNative({type:'opened',name,text,documentId:52}),{text,name});
  const check=async text=>assert.equal(await p.evaluate(()=>state.text),text);
  const selected=()=>f.evaluate(t=>t.value.slice(t.selectionStart,t.selectionEnd));
  const shot=async step=>{
    await p.waitForFunction(()=>!document.querySelector('#count').textContent.includes('统计')&&document.querySelector('#toast').hidden);
    await p.evaluate(async()=>{await document.fonts.ready;await new Promise(requestAnimationFrame)});
    assert.ok(await p.evaluate(()=>paper.scrollWidth<=paper.clientWidth));
    await p.screenshot({path:'test-results/sunrise-'+step+'.png',animations:'disabled'});
  };
  await open(source);await check(source);await shot('before');
  await q('#paper h3').click();await k.press('Meta+=');
  const raised=source.slice(1);await check(raised);await k.press('Escape');
  await q('#paper li').first().click();
  for(let i=0;i<2;i++){await k.press('Meta+ArrowRight');await k.press('ArrowRight')}
  await k.press('Meta+ArrowRight');await k.press('ArrowLeft');await k.press('Meta+d');assert.equal(await selected(),'sunrise');
  await k.press('Control+x');const marked=raised.replace('[ ]','[x]');await check(marked);
  const indented=marked.replace('- [x] 核对照片\n  文件名','  - [x] 核对照片\n    文件名')
    .replace('\n  - 备份原图','\n    - 备份原图');
  await k.press('Meta+]');await check(indented);assert.equal(await selected(),'sunrise');
  const boxes=selector=>q(selector).evaluateAll(els=>els.map(el=>{
    const r=el.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2];
  }));
  await shot('editing');const focused=await boxes('.mac-live-task');assert.equal(focused.length,2);
  await k.press('Meta+z');await check(marked);assert.equal(await selected(),'sunrise');
  await k.press('Meta+Shift+z');await check(indented);assert.equal(await selected(),'sunrise');
  await k.insertText('晨光');const changed=indented.replace('sunrise','晨光');await check(changed);
  await k.press('Meta+s');
  const saved=await p.evaluate(()=>sent.filter(m=>m.op==='save').at(-1)?.text);
  assert.deepEqual(Buffer.from(saved),Buffer.from(changed));
  await open(saved);await check(changed);
  assert.deepEqual(await q('li input[type=checkbox]').evaluateAll(els=>els.map(e=>e.checked)),[true,false]);
  await shot('read');
  const reading=await boxes('#paper li input[type=checkbox]');
  for(const [i,values] of focused.entries())for(const [axis,x] of values.entries())
    assert.ok(Math.abs(x-reading[i][axis])<1.1,JSON.stringify({focused,reading}));
  console.log('Mac sunrise draft from heading promotion through task selection, indent, undo, redo, save and reload passed');
},{width:940,height:620});
