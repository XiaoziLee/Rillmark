import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {test} from '../browser.mjs';

const name='动能与速度试写.md',text=readFileSync('docs/'+name,'utf8');
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];window.ipc={postMessage:s=>sent.push(JSON.parse(s))};
  });
  await p.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,id)=>p.evaluate(({name,text,id})=>rillNative({type:'opened',name,text,documentId:id}),{name,text,id});
  const check=async(expected,changed)=>assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[expected,changed]);
  await open(text,1);
  assert.equal(await q('#paper table tbody tr').count(),2);
  await q('#paper mfrac').click();
  const tag='.equation-preview math > mtable > mtr > mtd:last-child mtext';
  assert.equal(await q(tag).textContent(),'(1)');
  await p.evaluate(async()=>{await document.fonts.ready;await new Promise(requestAnimationFrame)});
  await p.screenshot({path:'test-results/mac-energy.png',animations:'disabled'});
  await k.press('Meta+a');await k.insertText('E=\\frac{1}{2}mv^2');
  await k.press('Enter');await k.press('Tab');await k.insertText('+U(x)');await check(text,false);
  await k.press('Meta+Enter');assert.equal(await f.inputValue(),'');
  await k.insertText('第一项是动能。');
  const updated=text.replace('### 从同一','第一项是动能。\n\n### 从同一');
  await check(updated,true);await k.press('Meta+z');await k.press('Meta+z');await check(text,false);
  assert.equal(await f.evaluate(el=>el.selectionStart),3+'E=\\frac{1}{2}mv^2\n  +U(x)'.length);
  await k.press('Meta+Shift+z');await k.press('Meta+Shift+z');await check(updated,true);
  await k.press('Meta+s');assert.equal(await p.evaluate(()=>sent.find(m=>m.op==='save')?.text),updated);
  await p.evaluate(()=>rillNative({type:'saved',name:'动能与速度试写.md'}));
  await open(updated,2);await check(updated,false);
  assert.equal(await q('#paper h3').last().textContent(),'从同一个位置开始比较');
  assert.equal(await q('#paper mfrac').count(),1);assert.equal(await q('#paper table tbody tr').count(),2);
},{width:910,height:820});
console.log('Mac energy sample rebuilt with keys, inserted prose before a heading, undid twice and reproduced every saved character');
