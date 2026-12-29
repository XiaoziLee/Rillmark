// The same short manuscript can be opened in both editors on the Mac.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {test} from '../browser.mjs';

const name='交互试写.md',text=readFileSync('docs/'+name,'utf8');
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(({name,text})=>rillNative({type:'opened',name,text,documentId:32}),{name,text});
  await p.evaluate(async()=>{await document.fonts.ready});
  const shot=async id=>{
    await p.evaluate(()=>new Promise(requestAnimationFrame));
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty,paper.scrollWidth<=paper.clientWidth]),[text,false,true]);
    await p.screenshot({path:'test-results/mac-'+id+'.png',animations:'disabled'});
  };
  const box=await q('#paper strong').boundingBox();
  await p.mouse.dblclick(box.x+16,box.y+box.height/2);
  assert.equal(await q('.inline-sheet strong .mac-text-selection').textContent(),'original');
  assert.equal(await q('.inline-sheet em').textContent(),'after');
  assert.equal(await q('.inline-sheet code').textContent(),'pixel');
  await p.waitForFunction(()=>document.getElementById('count').textContent.startsWith('选中 '));
  await shot('selection');
  assert.ok(await q('#selection-tools').isHidden());
  await k.insertText('初始');await k.press('Meta+z');
  await q('h3').click();
  await k.press('Meta+ArrowLeft');
  assert.equal(await f.evaluate(el=>el.selectionStart),4);
  assert.equal(await q('.inline-sheet h3').textContent(),'光与影');
  await shot('heading');
  await q('blockquote p').last().click();await k.press('Meta+ArrowLeft');
  await k.press('Backspace');assert.ok((await f.inputValue()).includes('地方。再看'));
  await k.press('Meta+z');await shot('quote');
  await q('a[data-heading]').click();assert.equal(await q('.mac-link-address').textContent(),'#亮度');
  await shot('link');
},{width:940,height:1010});
console.log('Mac selection, heading, quote join and link retained the entire manuscript after editing and undo');
